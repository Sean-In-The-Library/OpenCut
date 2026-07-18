param(
	[ValidateRange(1024, 65535)]
	[int]$PreferredPort = 3210,
	[switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $repoRoot "apps\web"
$standaloneRoot = Join-Path $webRoot ".next\standalone"
$appDataRoot = Join-Path ([Environment]::GetFolderPath("LocalApplicationData")) "SeanOpenCut"
$logDirectory = Join-Path $appDataRoot "logs"
$browserProfile = Join-Path $appDataRoot "EdgeProfile"
$appUrl = "http://127.0.0.1:$PreferredPort/projects"
$statusUrl = "http://127.0.0.1:$PreferredPort/api/desktop/status"

function Show-LauncherError {
	param([string]$Message)

	if ($NoBrowser) {
		Write-Error $Message
		return
	}

	Add-Type -AssemblyName PresentationFramework
	[System.Windows.MessageBox]::Show(
		$Message,
		"Sean // Cut",
		[System.Windows.MessageBoxButton]::OK,
		[System.Windows.MessageBoxImage]::Error
	) | Out-Null
}

function Get-DesktopStatus {
	try {
		$requestParameters = @{
			Uri = $statusUrl
			UseBasicParsing = $true
			TimeoutSec = 2
			Headers = @{ "Cache-Control" = "no-store" }
		}
		$response = Invoke-WebRequest @requestParameters
		return $response.Content | ConvertFrom-Json
	} catch {
		return $null
	}
}

function Test-LocalPortInUse {
	$client = New-Object System.Net.Sockets.TcpClient
	try {
		$connection = $client.BeginConnect("127.0.0.1", $PreferredPort, $null, $null)
		if (-not $connection.AsyncWaitHandle.WaitOne(400)) {
			return $false
		}
		$client.EndConnect($connection)
		return $true
	} catch {
		return $false
	} finally {
		$client.Dispose()
	}
}

function Find-EdgeExecutable {
	$programFiles = [Environment]::GetFolderPath("ProgramFiles")
	$programFilesX86 = [Environment]::GetFolderPath("ProgramFilesX86")
	$localAppData = [Environment]::GetFolderPath("LocalApplicationData")
	$candidates = @(
		(Join-Path $programFilesX86 "Microsoft\Edge\Application\msedge.exe"),
		(Join-Path $programFiles "Microsoft\Edge\Application\msedge.exe"),
		(Join-Path $localAppData "Microsoft\Edge\Application\msedge.exe")
	)

	return $candidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
}

function Start-DesktopWindow {
	if ($NoBrowser) {
		return $null
	}

	$edgeExecutable = Find-EdgeExecutable
	if ($edgeExecutable) {
		New-Item -ItemType Directory -Force -Path $browserProfile | Out-Null
		$arguments = @(
			"--app=$appUrl",
			"--user-data-dir=`"$browserProfile`"",
			"--no-first-run",
			"--no-default-browser-check",
			"--disable-background-mode"
		)
		return Start-Process -FilePath $edgeExecutable -ArgumentList $arguments -PassThru
	}

	Start-Process $appUrl | Out-Null
	return $null
}

function Get-DesktopEdgeProcessIds {
	$profilePath = $browserProfile
	return Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe'" |
		Where-Object {
			$_.CommandLine -and
			$_.CommandLine.IndexOf($profilePath, [StringComparison]::OrdinalIgnoreCase) -ge 0
		} |
		ForEach-Object { [int]$_.ProcessId }
}

function Stop-DesktopEdgeProcesses {
	Get-DesktopEdgeProcessIds | ForEach-Object {
		Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue
	}
}

function Stop-ProcessTree {
	param([int]$RootProcessId)

	$allProcesses = Get-CimInstance Win32_Process
	$childrenByParent = @{}
	foreach ($process in $allProcesses) {
		$parentId = [int]$process.ParentProcessId
		if (-not $childrenByParent.ContainsKey($parentId)) {
			$childrenByParent[$parentId] = New-Object System.Collections.Generic.List[int]
		}
		$childrenByParent[$parentId].Add([int]$process.ProcessId)
	}

	$processIds = New-Object System.Collections.Generic.List[int]
	function Add-Descendants {
		param([int]$ProcessId)
		if ($childrenByParent.ContainsKey($ProcessId)) {
			foreach ($childId in $childrenByParent[$ProcessId]) {
				Add-Descendants -ProcessId $childId
			}
		}
		$processIds.Add($ProcessId)
	}

	Add-Descendants -ProcessId $RootProcessId
	foreach ($processId in $processIds) {
		Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
	}
}

function New-SessionToken {
	$bytes = New-Object byte[] 32
	$generator = [Security.Cryptography.RandomNumberGenerator]::Create()
	try {
		$generator.GetBytes($bytes)
	} finally {
		$generator.Dispose()
	}

	return -join ($bytes | ForEach-Object { $_.ToString("x2") })
}

if (-not (Test-Path -LiteralPath $webRoot)) {
	Show-LauncherError "Sean // Cut could not find its application files at:`n$webRoot"
	exit 1
}

$existingStatus = Get-DesktopStatus
if ($existingStatus -and $existingStatus.canQuit -eq $true) {
	Start-DesktopWindow | Out-Null
	exit 0
}

if (Test-LocalPortInUse) {
	Show-LauncherError "Port $PreferredPort is already being used by another program. Close that program, then launch Sean // Cut again."
	exit 1
}

$serverCandidates = @(
	(Join-Path $standaloneRoot "apps\web\server.js"),
	(Join-Path $standaloneRoot "server.js")
)
$serverPath = $serverCandidates |
	Where-Object { Test-Path -LiteralPath $_ } |
	Select-Object -First 1

if (-not $serverPath) {
	Show-LauncherError "Sean // Cut has not been built for production. Run the shortcut installer again, or run:`n`npowershell -NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\build-sean-opencut.ps1`""
	exit 1
}

try {
	$nodeExecutable = (Get-Command node.exe -ErrorAction Stop).Source
} catch {
	Show-LauncherError "Sean // Cut requires Node.js to run its production server. Install Node.js, rebuild Sean // Cut, and try again."
	exit 1
}

New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$sessionToken = New-SessionToken
$authSecret = New-SessionToken
$quitFile = Join-Path ([IO.Path]::GetTempPath()) "opencut-director-quit-$([Guid]::NewGuid().ToString('N')).signal"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$stdoutLog = Join-Path $logDirectory "opencut-$timestamp.stdout.log"
$stderrLog = Join-Path $logDirectory "opencut-$timestamp.stderr.log"

$forcedRuntimeEnvironment = [ordered]@{
	OPENCUT_DESKTOP_SESSION_TOKEN = $sessionToken
	OPENCUT_DESKTOP_QUIT_FILE = $quitFile
	NODE_ENV = "production"
	HOSTNAME = "127.0.0.1"
	PORT = "$PreferredPort"
	NEXT_PUBLIC_SITE_URL = "http://127.0.0.1:$PreferredPort"
	BETTER_AUTH_SECRET = $authSecret
}
$runtimeEnvironmentDefaults = [ordered]@{
	NEXT_PUBLIC_MARBLE_API_URL = "https://api.marblecms.com"
	DATABASE_URL = "postgresql://opencut:opencut@127.0.0.1:5432/opencut"
	UPSTASH_REDIS_REST_URL = "http://127.0.0.1:8079"
	UPSTASH_REDIS_REST_TOKEN = "local-desktop-runtime-only"
	MARBLE_WORKSPACE_KEY = "local-desktop-runtime-only"
	FREESOUND_CLIENT_ID = "local-desktop-runtime-only"
	FREESOUND_API_KEY = "local-desktop-runtime-only"
}
$previousRuntimeEnvironment = @{}
$serverProcess = $null

try {
	foreach ($entry in $forcedRuntimeEnvironment.GetEnumerator()) {
		$previousRuntimeEnvironment[$entry.Key] = [Environment]::GetEnvironmentVariable($entry.Key, "Process")
		[Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, "Process")
	}
	foreach ($entry in $runtimeEnvironmentDefaults.GetEnumerator()) {
		$previousValue = [Environment]::GetEnvironmentVariable($entry.Key, "Process")
		$previousRuntimeEnvironment[$entry.Key] = $previousValue
		if ([string]::IsNullOrWhiteSpace($previousValue)) {
			[Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, "Process")
		}
	}

	$startParameters = @{
		FilePath = $nodeExecutable
		ArgumentList = @("server.js")
		WorkingDirectory = (Split-Path -Parent $serverPath)
		WindowStyle = "Hidden"
		RedirectStandardOutput = $stdoutLog
		RedirectStandardError = $stderrLog
		PassThru = $true
	}
	$serverProcess = Start-Process @startParameters
} catch {
	Show-LauncherError "Sean // Cut could not start its local server.`n`n$($_.Exception.Message)"
	exit 1
} finally {
	foreach ($entry in $previousRuntimeEnvironment.GetEnumerator()) {
		[Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, "Process")
	}
}

$startupDeadline = (Get-Date).AddSeconds(20)
$desktopStatus = $null
while ((Get-Date) -lt $startupDeadline -and -not $serverProcess.HasExited) {
	$desktopStatus = Get-DesktopStatus
	if ($desktopStatus -and $desktopStatus.canQuit -eq $true) {
		break
	}
	Start-Sleep -Milliseconds 400
}

if (-not $desktopStatus -or $desktopStatus.canQuit -ne $true) {
	if (-not $serverProcess.HasExited) {
		Stop-ProcessTree -RootProcessId $serverProcess.Id
	}
	$details = ""
	if (Test-Path -LiteralPath $stderrLog) {
		$details = (Get-Content -LiteralPath $stderrLog -Tail 12) -join "`n"
	}
	if ($serverProcess.HasExited) {
		Show-LauncherError "Sean // Cut's production server stopped during startup (exit code $($serverProcess.ExitCode)). Details are in:`n$stderrLog`n`n$details"
	} else {
		Show-LauncherError "Sean // Cut's production server did not become ready within 20 seconds. Details are in:`n$stderrLog`n`n$details"
	}
	exit 1
}

$edgeProcess = Start-DesktopWindow
$quitRequested = $false
$closedWindowChecks = 0

try {
	while (-not $serverProcess.HasExited) {
		if (Test-Path -LiteralPath $quitFile) {
			$signal = [IO.File]::ReadAllText($quitFile)
			if ($signal -eq $sessionToken) {
				$quitRequested = $true
				Start-Sleep -Milliseconds 500
				break
			}
		}

		if ($edgeProcess) {
			if (@(Get-DesktopEdgeProcessIds).Count -eq 0) {
				$closedWindowChecks += 1
				if ($closedWindowChecks -ge 3) {
					break
				}
			} else {
				$closedWindowChecks = 0
			}
		}

		Start-Sleep -Milliseconds 350
	}
} finally {
	if (-not $serverProcess.HasExited) {
		Stop-ProcessTree -RootProcessId $serverProcess.Id
	}

	if ($edgeProcess -or $quitRequested) {
		Stop-DesktopEdgeProcesses
	}

	if (Test-Path -LiteralPath $quitFile) {
		Remove-Item -LiteralPath $quitFile -Force
	}
}
