param(
  [Parameter(Mandatory = $true)]
  [string]$ServerUrl
)

$ErrorActionPreference = 'Stop'
$configPath = Join-Path $PSScriptRoot 'capacitor.config.json'
$config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
$uri = [Uri]$ServerUrl
if (-not $uri.IsAbsoluteUri -or $uri.Scheme -notin @('http', 'https') -or -not $uri.Host -or
    $uri.UserInfo -or $uri.Query -or $uri.Fragment) {
  throw 'ServerUrl must be an absolute HTTP(S) URL without credentials, query parameters, or a fragment.'
}

$hostName = $uri.DnsSafeHost.ToLowerInvariant()
$parsedAddress = $null
$isIpAddress = [System.Net.IPAddress]::TryParse($hostName.Trim('[', ']'), [ref]$parsedAddress)
$isPrivateIpAddress = $false
if ($isIpAddress) {
  $addressBytes = $parsedAddress.GetAddressBytes()
  if ($addressBytes.Length -eq 4) {
    $isPrivateIpAddress = $addressBytes[0] -eq 10 -or $addressBytes[0] -eq 127 -or
      ($addressBytes[0] -eq 172 -and $addressBytes[1] -ge 16 -and $addressBytes[1] -le 31) -or
      ($addressBytes[0] -eq 192 -and $addressBytes[1] -eq 168)
  } else {
    $isPrivateIpAddress = [System.Net.IPAddress]::IsLoopback($parsedAddress) -or
      $parsedAddress.IsIPv6LinkLocal -or $parsedAddress.IsIPv6SiteLocal
  }
}
$isLocalHttpHost = $hostName -in @('localhost', '127.0.0.1', '::1') -or
  $hostName.EndsWith('.localhost') -or $hostName.EndsWith('.local') -or $isPrivateIpAddress
if ($uri.Scheme -eq 'http' -and -not $isLocalHttpHost) {
  throw 'Public app servers must use HTTPS. HTTP is allowed only for localhost or a private LAN address.'
}
$config.server.url = $ServerUrl.TrimEnd('/')
$config.server.cleartext = ($uri.Scheme -eq 'http')
$config.android.allowMixedContent = ($uri.Scheme -eq 'http')
$config | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $configPath -Encoding UTF8

$networkConfigScript = Join-Path $PSScriptRoot 'scripts\configure-mobile-network.js'
node $networkConfigScript
if ($LASTEXITCODE -ne 0) {
  throw 'Android network configuration failed; no APK should be built from this configuration.'
}

if ($uri.Scheme -eq 'http' -and $hostName -notin @('localhost', '127.0.0.1', '::1') -and
    -not $hostName.EndsWith('.localhost')) {
  $ruleName = 'SEBEI 360 MEDIA'
  $existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
  if (-not $existing) {
    try {
      New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort $uri.Port -Action Allow -Profile Private | Out-Null
    } catch {
      throw "The private-network firewall rule could not be added. Run this script from an Administrator PowerShell window: $PSCommandPath -ServerUrl '$ServerUrl'"
    }
  }
}

Write-Host "Mobile server configured at $($config.server.url)"
if ($uri.Scheme -eq 'https') {
  Write-Host 'HTTPS is enabled; no local inbound firewall rule was opened.'
} else {
  Write-Host 'HTTP is restricted to the configured local development host.'
}
Write-Host 'Run npm.cmd run mobile:sync and .\build-mobile.ps1 to rebuild the APK.'
