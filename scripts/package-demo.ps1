[CmdletBinding()]
param([string]$OutputDirectory = "artifacts\static-demo")
$ErrorActionPreference = "Stop"
$repositoryRoot = Split-Path -Parent $PSScriptRoot
$output = Join-Path $repositoryRoot $OutputDirectory
if (Test-Path $output) { Remove-Item -LiteralPath $output -Recurse -Force }
New-Item -ItemType Directory -Force -Path $output | Out-Null
foreach ($relative in @("index.html","favicon.svg","src","vendor\three-r179.1")) {
  $source = Join-Path $repositoryRoot $relative
  if (-not (Test-Path $source)) { throw "Required static input is missing: $relative" }
  $destination = Join-Path $output $relative
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
  Copy-Item -LiteralPath $source -Destination $destination -Recurse
}
if (Test-Path (Join-Path $repositoryRoot "docs")) {
  $docsDestination = Join-Path $output "docs"
  New-Item -ItemType Directory -Force -Path $docsDestination | Out-Null
  Copy-Item -LiteralPath (Join-Path $repositoryRoot "docs") -Destination $docsDestination -Recurse
}
$expectedThreeModuleSha256 = "11f726656764ce72b9e5b0880e77e02a6181ab1d3382d9676ead23ef04e136c9"
$expectedThreeCoreSha256 = "58018be79ec42c8e683e13abe7ff4de9095b5d49d8424dbcc57e09ef153633ce"
$threeModuleRelativePath = "vendor/three-r179.1/build/three.module.js"
$threeModulePath = Join-Path $output $threeModuleRelativePath
$threeCorePath = Join-Path $output "vendor\three-r179.1\build\three.core.js"
if ((Get-FileHash -LiteralPath $threeModulePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedThreeModuleSha256) { throw "Vendored Three.js module digest mismatch." }
if ((Get-FileHash -LiteralPath $threeCorePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedThreeCoreSha256) { throw "Vendored Three.js core digest mismatch." }
$requiredThreeModules = @("three.core.js","EffectComposer.js","MaskPass.js","UnrealBloomPass.js","LuminosityHighPassShader.js")
foreach ($name in $requiredThreeModules) { if (-not (Get-ChildItem -LiteralPath (Join-Path $output "vendor\three-r179.1") -File -Recurse | Where-Object Name -eq $name)) { throw "Missing vendored dependency: $name" } }
$files = Get-ChildItem -LiteralPath $output -File -Recurse | ForEach-Object {
  $relative = $_.FullName.Substring($output.Length).TrimStart('\').Replace('\','/')
  [ordered]@{ path = $relative; bytes = $_.Length; SHA256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant() }
} | Sort-Object path
$manifest = [ordered]@{
  schemaVersion = 1
  package = "maTumbo-static-demo"
  credentialsRequired = $false
  externalDeployment = $false
  storage = "browser-local-only"
  files = @($files)
}
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $output "manifest.json") -Encoding UTF8
Write-Host "Created deterministic local package: $output"
Write-Host "SHA256 manifest: manifest.json"
