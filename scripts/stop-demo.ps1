[CmdletBinding()]
param()
$ErrorActionPreference = "Stop"
$stateFile = Join-Path $env:LOCALAPPDATA "maTumbo\demo-launch\processes.json"
if (-not (Test-Path $stateFile)) { Write-Host "No recorded maTumbo launcher processes."; exit 0 }
$record = Get-Content -LiteralPath $stateFile -Raw | ConvertFrom-Json
foreach ($ProcessId in @($record.staticPid,$record.apiPid)) {
  if (-not $ProcessId) { continue }
  $process = Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId" -ErrorAction SilentlyContinue
  if (-not $process) { continue }
  $commandLine = [string]$process.CommandLine
  $isStatic = $ProcessId -eq $record.staticPid -and $commandLine -match "http.server\s+$([int]$record.staticPort)" -and $process.ExecutablePath -match "python"
  $isApi = $ProcessId -eq $record.apiPid -and $commandLine.Contains([string]$record.apiScript)
  if ($isStatic -or $isApi) { Stop-Process -Id $ProcessId -ErrorAction SilentlyContinue }
}
Remove-Item -LiteralPath $stateFile -Force -ErrorAction SilentlyContinue
Write-Host "Stopped only recorded launcher-owned processes."
