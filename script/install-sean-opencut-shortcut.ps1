param(
	[string]$ShortcutName = "Sean - OpenCut Director"
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$buildScriptPath = Join-Path $PSScriptRoot "build-sean-opencut.ps1"
$launcherPath = Join-Path $PSScriptRoot "launch-sean-opencut.ps1"
$iconPath = Join-Path $repoRoot "apps\web\public\favicon.ico"
$desktopPath = [Environment]::GetFolderPath("DesktopDirectory")
$shortcutPath = Join-Path $desktopPath "$ShortcutName.lnk"
$windowsPowerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"

if (-not (Test-Path -LiteralPath $buildScriptPath)) {
	throw "Build script not found: $buildScriptPath"
}

if (-not (Test-Path -LiteralPath $launcherPath)) {
	throw "Launcher not found: $launcherPath"
}

if (-not (Test-Path -LiteralPath $windowsPowerShell)) {
	throw "Windows PowerShell not found: $windowsPowerShell"
}

Write-Output "Building Sean // Cut before installing the desktop shortcut..."
& $buildScriptPath

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $windowsPowerShell
$shortcut.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcherPath`""
$shortcut.WorkingDirectory = $repoRoot
$shortcut.Description = "Launch Sean // Cut AI video editor"
if (Test-Path -LiteralPath $iconPath) {
	$shortcut.IconLocation = "$iconPath,0"
}
$shortcut.Save()

Write-Output $shortcutPath
