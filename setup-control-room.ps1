can you now make it ready for hosting
$ErrorActionPreference = 'Stop'

$displayName = Read-Host 'Control Room administrator name'
$email = Read-Host 'Control Room administrator email'
$password = Read-Host 'Choose a new password (12 or more characters)' -AsSecureString
$confirmation = Read-Host 'Confirm the new password' -AsSecureString
$passwordPointer = [IntPtr]::Zero
$confirmationPointer = [IntPtr]::Zero

try {
  $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
  $confirmationPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($confirmation)
  $plainPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)
  $confirmedPassword = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($confirmationPointer)
  if ($plainPassword -cne $confirmedPassword) {
    throw 'The passwords do not match.'
  }
  [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
  $payload = [ordered]@{
    displayName = $displayName
    email = $email
    password = $plainPassword
  } | ConvertTo-Json -Compress
  $payload | node (Join-Path $PSScriptRoot 'setup-control-room.js')
  if ($LASTEXITCODE -ne 0) {
    throw 'Control Room setup did not complete.'
  }
} finally {
  if ($passwordPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  }
  if ($confirmationPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($confirmationPointer)
  }
  $plainPassword = $null
  $confirmedPassword = $null
}
