param(
  [switch]$AllowLocalDevelopmentServer
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$configPath = Join-Path $PSScriptRoot 'capacitor.config.json'
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$configuredUrl = [string]$config.server.url
$serverUri = $null
if (-not [Uri]::TryCreate($configuredUrl, [UriKind]::Absolute, [ref]$serverUri) -or
    $serverUri.Scheme -notin @('http', 'https')) {
  throw 'Configure the mobile backend first: .\configure-mobile-access.ps1 -ServerUrl ''https://<your-deployed-host>''.'
}
if ($serverUri.Scheme -ne 'https' -and -not $AllowLocalDevelopmentServer) {
  throw 'Mobile release builds require HTTPS. For same-Wi-Fi development only, pass -AllowLocalDevelopmentServer after configuring a private HTTP URL.'
}

$defaultJdk = Get-ChildItem 'C:\Program Files\Microsoft\jdk-21*' -Directory -ErrorAction SilentlyContinue |
  Sort-Object Name -Descending |
  Select-Object -First 1
if ($defaultJdk) {
  $env:JAVA_HOME = $defaultJdk.FullName
  $env:Path = "$($defaultJdk.FullName)\bin;$env:Path"
}
if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
  throw 'JDK 21 is required. Install Microsoft OpenJDK 21 and run this script again.'
}
if (-not $env:ANDROID_HOME -and -not $env:ANDROID_SDK_ROOT) {
  $defaultSdk = 'C:\Android\Sdk'
  if (Test-Path $defaultSdk) {
    $env:ANDROID_HOME = $defaultSdk
    $env:ANDROID_SDK_ROOT = $defaultSdk
  } else {
    throw 'Android SDK is required. Install Android Studio/SDK and set ANDROID_HOME before running this script.'
  }
}

if (-not (Test-Path (Join-Path $PSScriptRoot 'android'))) {
  npm.cmd run mobile:add
}
npm.cmd run mobile:build
Write-Host "Downloadable APK: $PSScriptRoot\downloads\SEBEI-360-MEDIA.apk"
