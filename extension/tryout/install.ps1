# TurboViewer test for Windows: puts it in the folder TurboViewer-test of your account, beside the TurboViewer you may have. That one is not touched.
#   install or update:  irm https://github.com/TurboNZL/turboui/releases/download/@TAG@/install-test.ps1 | iex
param([switch]$Remove, [string]$File = '')
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
$root = Join-Path $env:USERPROFILE 'TurboViewer-test'; $data = Join-Path $root 'TurboViewer'; $ext = Join-Path $data 'extension'; $name = 'com.turbonzl.turboviewer_test'
$browsers = 'Google\Chrome', 'Chromium', 'BraveSoftware\Brave-Browser', 'Microsoft\Edge', 'Vivaldi', 'Thorium'
if ($Remove) {
  foreach ($b in $browsers) { [Microsoft.Win32.Registry]::CurrentUser.DeleteSubKeyTree("Software\$b\NativeMessagingHosts\$name", $false) }
  if (Test-Path "$data\turboviewer-helper.exe") { Remove-Item -Recurse -Force $root }
  Write-Host "Removed. Also press Remove on 'TurboViewer test' on your browser's extensions page."; return
}
$tmp = Join-Path $env:TEMP "tv-test-$([guid]::NewGuid())"; New-Item -ItemType Directory $tmp | Out-Null
try {
  if (-not $File) { $File = "$tmp\t.tgz"; Invoke-WebRequest -UseBasicParsing -OutFile $File 'https://github.com/TurboNZL/turboui/releases/download/@TAG@/turboviewer-test-windows.tar.gz' }
  New-Item -ItemType Directory "$tmp\new" | Out-Null; & "$env:SystemRoot\System32\tar.exe" -xzf $File -C "$tmp\new"; if ($LASTEXITCODE) { throw 'The download could not be opened.' }
  New-Item -ItemType Directory -Force $data | Out-Null
  if (Test-Path $ext) { Remove-Item -Recurse -Force $ext }; Move-Item "$tmp\new" $ext
  $exe = "$data\turboviewer-helper.exe" # one that runs cannot be replaced, but it can be moved aside
  if (Test-Path $exe) { Remove-Item -Force "$exe.old" -ErrorAction SilentlyContinue; Move-Item -Force $exe "$exe.old" }
  Copy-Item "$ext\native\turboviewer-helper.exe" $exe
} finally { Remove-Item -Recurse -Force $tmp }
# the helper keeps its things in this folder and nowhere else
[IO.File]::WriteAllText("$data\start.cmd", "@echo off`r`nset `"LOCALAPPDATA=%~dp0..`"`r`n`"%~dp0turboviewer-helper.exe`" %*`r`n")
& "$data\start.cmd" --status | Out-Null; if ($LASTEXITCODE) { throw 'The helper does not run on this computer.' }
$old = Join-Path $env:LOCALAPPDATA 'TurboViewer\history\turboviewer-history.json'
if ((Test-Path $old) -and -not (Test-Path "$data\history.db")) { $n = & "$data\start.cmd" --take $old; Write-Host "It has a copy of your history: $n watches." }
$json = "$data\$name.json"
[IO.File]::WriteAllText($json, ([ordered]@{ name = $name; description = 'TurboViewer test'; path = "$data\start.cmd"; type = 'stdio'; allowed_origins = @('chrome-extension://@ID@/') } | ConvertTo-Json))
foreach ($b in $browsers) { $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\$b\NativeMessagingHosts\$name"); $k.SetValue('', $json); $k.Close() }
Write-Host "TurboViewer test is in $ext"
Write-Host ''
Write-Host 'In your browser, on the page brave://extensions (or chrome://extensions, edge://extensions):'
Write-Host '  1. If TurboViewer is there already, switch it OFF.'
Write-Host "  2. Switch on Developer mode, press 'Load unpacked' and choose: $ext"
Write-Host '  3. Open youtube.com.'
