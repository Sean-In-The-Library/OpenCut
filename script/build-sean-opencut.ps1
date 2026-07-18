param(
	[switch]$SkipInstall
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $repoRoot "apps\web"
$nextRoot = Join-Path $webRoot ".next"
$standaloneRoot = Join-Path $nextRoot "standalone"
$buildEnvironmentDefaults = [ordered]@{
	NEXT_PUBLIC_SITE_URL = "http://127.0.0.1:3210"
	NEXT_PUBLIC_MARBLE_API_URL = "https://api.marblecms.com"
	DATABASE_URL = "postgresql://opencut:opencut@127.0.0.1:5432/opencut"
	BETTER_AUTH_SECRET = ([Guid]::NewGuid().ToString("N") + [Guid]::NewGuid().ToString("N"))
	UPSTASH_REDIS_REST_URL = "http://127.0.0.1:8079"
	UPSTASH_REDIS_REST_TOKEN = "local-desktop-build-only"
	MARBLE_WORKSPACE_KEY = "local-desktop-build-only"
	FREESOUND_CLIENT_ID = "local-desktop-build-only"
	FREESOUND_API_KEY = "local-desktop-build-only"
}

function Invoke-BunCommand {
	param(
		[Parameter(Mandatory = $true)]
		[string[]]$Arguments,
		[Parameter(Mandatory = $true)]
		[string]$FailureMessage
	)

	Push-Location -LiteralPath $repoRoot
	try {
		& $script:npxExecutable -y "bun@1.2.18" @Arguments
		if ($LASTEXITCODE -ne 0) {
			throw "$FailureMessage (exit code $LASTEXITCODE)."
		}
	} finally {
		Pop-Location
	}
}

if (-not (Test-Path -LiteralPath $webRoot)) {
	throw "Sean // Cut could not find its web application at: $webRoot"
}

try {
	$npxExecutable = (Get-Command npx.cmd -ErrorAction Stop).Source
} catch {
	throw "Sean // Cut requires Node.js and npx to build. Install Node.js, then run this script again."
}

if (-not $SkipInstall) {
	Write-Output "Installing Sean // Cut dependencies from bun.lock..."
	Invoke-BunCommand -Arguments @("install", "--frozen-lockfile") -FailureMessage "Dependency installation failed"
}

Write-Output "Building the Sean // Cut production server..."
$previousBuildEnvironment = @{}
try {
	foreach ($entry in $buildEnvironmentDefaults.GetEnumerator()) {
		$previousValue = [Environment]::GetEnvironmentVariable($entry.Key, "Process")
		$previousBuildEnvironment[$entry.Key] = $previousValue
		if ([string]::IsNullOrWhiteSpace($previousValue)) {
			[Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, "Process")
		}
	}

	Invoke-BunCommand -Arguments @("run", "build:web") -FailureMessage "The Sean // Cut production build failed"
} finally {
	foreach ($entry in $previousBuildEnvironment.GetEnumerator()) {
		[Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, "Process")
	}
}

$serverCandidates = @(
	(Join-Path $standaloneRoot "apps\web\server.js"),
	(Join-Path $standaloneRoot "server.js")
)
$serverPath = $serverCandidates |
	Where-Object { Test-Path -LiteralPath $_ } |
	Select-Object -First 1

if (-not $serverPath) {
	throw "The build completed without generating a standalone server under: $standaloneRoot"
}

$runtimeRoot = Split-Path -Parent $serverPath
$publicSource = Join-Path $webRoot "public"
$staticSource = Join-Path $nextRoot "static"

if (Test-Path -LiteralPath $publicSource) {
	Copy-Item -LiteralPath $publicSource -Destination $runtimeRoot -Recurse -Force
}

if (-not (Test-Path -LiteralPath $staticSource)) {
	throw "The production build did not generate its static assets at: $staticSource"
}

$runtimeNextRoot = Join-Path $runtimeRoot ".next"
New-Item -ItemType Directory -Force -Path $runtimeNextRoot | Out-Null
Copy-Item -LiteralPath $staticSource -Destination $runtimeNextRoot -Recurse -Force

Write-Output "Sean // Cut production build ready:"
Write-Output $serverPath
