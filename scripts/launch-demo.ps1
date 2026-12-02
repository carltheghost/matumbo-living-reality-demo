[CmdletBinding()]
param(
  [ValidateRange(1024,65535)][int]$StaticPort = 4173,
  [ValidateRange(1024,65535)][int]$ApiPort = 4174,
  [switch]$OpenBrowser,
  [switch]$NoMemoryApi
)
$ErrorActionPreference = "Stop"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$apiScript = Join-Path $repositoryRoot "runtime\merge4\memory-api.mjs"
$stateDirectory = Join-Path $env:LOCALAPPDATA "maTumbo\demo-launch"
$stateFile = Join-Path $stateDirectory "processes.json"
New-Item -ItemType Directory -Force -Path $stateDirectory | Out-Null
if (Test-Path $stateFile) { & (Join-Path $PSScriptRoot "stop-demo.ps1") }
$staticPid = $null
$apiPid = $null
try {
  $static = Start-Process -FilePath "python" -ArgumentList @("-m","http.server",$StaticPort,"--bind","127.0.0.1") -WorkingDirectory $repositoryRoot -PassThru -WindowStyle Hidden
  $staticPid = $static.Id
  if (-not $NoMemoryApi -and (Test-Path $apiScript)) {
    $env:MATUMBO_STORAGE = "memory"
    $api = Start-Process -FilePath "node" -ArgumentList @($apiScript,"--port",$ApiPort) -WorkingDirectory $repositoryRoot -PassThru -WindowStyle Hidden
    $apiPid = $api.Id
  }
  $record = [ordered]@{ staticPid = $staticPid; apiPid = $apiPid; staticPort = $StaticPort; apiPort = $ApiPort; apiScript = $apiScript; repositoryRoot = $repositoryRoot }
  $record | ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding UTF8
  $StaticUrl = "http://localhost:$StaticPort/?fresh=20260903-reality-lens"
  $healthUrl = "http://localhost:$ApiPort/api/health"
  Write-Host "maTumbo local demo: $StaticUrl"
  if ($apiPid) { Write-Host "Optional memory API: $healthUrl (MATUMBO_STORAGE = "memory")" } else { Write-Host "Optional memory API: not started" }
  if ($OpenBrowser) { Start-Process $StaticUrl }
  & (Join-Path $PSScriptRoot "verify-demo-launch.ps1") -StaticPort $StaticPort -ApiPort $ApiPort -NoMemoryApi:($NoMemoryApi -or -not $apiPid)
} catch {
  if ($staticPid) { Stop-Process -Id $staticPid -ErrorAction SilentlyContinue }
  if ($apiPid) { Stop-Process -Id $apiPid -ErrorAction SilentlyContinue }
  throw
}
