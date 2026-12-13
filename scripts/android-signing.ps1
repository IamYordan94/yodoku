# android-signing.ps1 - set up Android signing on this computer, with a new password.
#
# Run it yourself, in the project folder:
#   powershell -ExecutionPolicy Bypass -File scripts\android-signing.ps1
#
# It asks for the current signing password and for a new one. Then it:
#   1. makes a safety copy of the key file,
#   2. changes the password of the key file,
#   3. writes android\keystore.properties, which the Android build needs.
# The password is never shown, and that file is never uploaded to GitHub.
param(
  [string]$KeyFile = (Join-Path $HOME 'yodoku-release.keystore'),
  [string]$SettingsFile = (Join-Path (Split-Path $PSScriptRoot -Parent) 'android\keystore.properties'),
  [string]$Alias = 'yodoku',
  [string]$KeyTool = 'C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe'
)
$ErrorActionPreference = 'Stop'

function ConvertTo-PlainText([securestring]$Secret) {
  $p = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secret)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($p) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($p) }
}
# Passwords go to keytool through the environment, so they are not in any command line.
function Test-KeyPassword([string]$File, [string]$Password) {
  $env:YK_PASS = $Password
  & $KeyTool -list -keystore $File -alias $Alias -storepass:env YK_PASS 2>$null | Out-Null
  return ($LASTEXITCODE -eq 0)
}

try {
  if (-not (Test-Path $KeyFile)) { Write-Host "The key file is not here: $KeyFile"; exit 1 }
  if (-not (Test-Path $KeyTool)) { Write-Host "Android Studio's keytool is not here: $KeyTool"; exit 1 }

  $old = ConvertTo-PlainText (Read-Host 'Current signing password' -AsSecureString)
  if (-not (Test-KeyPassword $KeyFile $old)) { Write-Host 'That is not the current password. Nothing was changed.'; exit 1 }

  Write-Host 'Correct. Now choose a new one: at least 12 letters and numbers, no spaces or symbols.'
  $new = ConvertTo-PlainText (Read-Host 'New signing password' -AsSecureString)
  if ($new -cnotmatch '^[A-Za-z0-9]{12,}$') { Write-Host 'It needs at least 12 characters, only letters and numbers. Nothing was changed.'; exit 1 }
  if ($new -ceq $old) { Write-Host 'That is the old password. Nothing was changed.'; exit 1 }
  $again = ConvertTo-PlainText (Read-Host 'The same new password again' -AsSecureString)
  if ($new -cne $again) { Write-Host 'The two are not the same. Nothing was changed.'; exit 1 }

  $copy = '{0}.before-{1}' -f $KeyFile, (Get-Date -Format 'yyyy-MM-dd-HHmmss')
  Copy-Item $KeyFile $copy
  # Work on a second file and swap at the end, so a failure cannot damage the key.
  $work = "$KeyFile.new"
  Copy-Item $KeyFile $work -Force
  $env:YK_PASS = $old; $env:YK_NEW = $new
  & $KeyTool -storepasswd -keystore $work -storepass:env YK_PASS -new:env YK_NEW 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0 -or -not (Test-KeyPassword $work $new)) {
    Remove-Item $work -Force
    Write-Host 'The password could not be changed. Your key file is as it was.'
    exit 1
  }
  Move-Item $work $KeyFile -Force

  $lines = @(
    "storeFile=$($KeyFile -replace '\\', '/')",
    "storePassword=$new",
    "keyAlias=$Alias",
    "keyPassword=$new"
  )
  [IO.File]::WriteAllLines($SettingsFile, $lines)

  Write-Host ''
  Write-Host 'Done. The password is changed and this computer can sign the app.'
  Write-Host 'Save the new password in your password manager now. Without it you cannot update the app.'
  Write-Host "Safety copy of the old key file: $copy"

} finally {
  Remove-Item Env:YK_PASS, Env:YK_NEW -ErrorAction SilentlyContinue
  $old = $new = $again = $null
}
exit 0
