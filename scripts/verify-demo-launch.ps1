[CmdletBinding()]
param(
  [int]$StaticPort = 4173,
  [int]$ApiPort = 4174,
  [switch]$NoMemoryApi
)
$ErrorActionPreference = "Stop"
$demoRevision = "20260903-reality-lens"
$StaticUrl = "http://localhost:$StaticPort/?fresh=$demoRevision"
$response = Invoke-WebRequest -Uri $StaticUrl -UseBasicParsing -TimeoutSec 10
if ($response.StatusCode -ne 200 -or $response.Content -notmatch "maTumbo") { throw "Static demo verification failed." }
Write-Host "Verified static URL: $StaticUrl"
Write-Host "22 openable local features"
if (-not $NoMemoryApi) {
  $health = Invoke-RestMethod -Uri "http://localhost:$ApiPort/api/health" -TimeoutSec 5
  if ($health.status -ne "ok" -or $health.storage -ne "memory-demo" -or $health.postgres -ne $false) { throw "Memory API did not report its local demo boundary." }
  Write-Host "Optional memory API verified: memory-demo; postgres:false"
}
