param(
	[ValidateRange(1024, 65535)]
	[int]$PreferredPort = 3210,
	[switch]$NoBrowser
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $repoRoot "apps\web"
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

New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$sessionToken = New-SessionToken
$quitFile = Join-Path ([IO.Path]::GetTempPath()) "opencut-director-quit-$([Guid]::NewGuid().ToString('N')).signal"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$stdoutLog = Join-Path $logDirectory "opencut-$timestamp.stdout.log"
$stderrLog = Join-Path $logDirectory "opencut-$timestamp.stderr.log"

$previousToken = [Environment]::GetEnvironmentVariable("OPENCUT_DESKTOP_SESSION_TOKEN", "Process")
$previousQuitFile = [Environment]::GetEnvironmentVariable("OPENCUT_DESKTOP_QUIT_FILE", "Process")
$serverProcess = $null

try {
	[Environment]::SetEnvironmentVariable("OPENCUT_DESKTOP_SESSION_TOKEN", $sessionToken, "Process")
	[Environment]::SetEnvironmentVariable("OPENCUT_DESKTOP_QUIT_FILE", $quitFile, "Process")

	$npxExecutable = (Get-Command npx.cmd -ErrorAction Stop).Source
	$startParameters = @{
		FilePath = $npxExecutable
		ArgumentList = @("-y", "bun@1.2.18", "run", "dev", "--", "--hostname", "127.0.0.1", "--port", "$PreferredPort")
		WorkingDirectory = $webRoot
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
	[Environment]::SetEnvironmentVariable("OPENCUT_DESKTOP_SESSION_TOKEN", $previousToken, "Process")
	[Environment]::SetEnvironmentVariable("OPENCUT_DESKTOP_QUIT_FILE", $previousQuitFile, "Process")
}

$startupDeadline = (Get-Date).AddSeconds(90)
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
	Show-LauncherError "Sean // Cut did not finish starting. Details are in:`n$stderrLog`n`n$details"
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
