# TurboViewer one-command installer for Windows (PowerShell 5 or 7):
#   irm https://raw.githubusercontent.com/TurboNZL/turboviewer/main/install.ps1 | iex
# Downloads the latest release into %LOCALAPPDATA%\TurboViewer\extension, asks which browser profile you want it in, and then:
#   Brave, Edge, Vivaldi, Chromium, Opera: adds a "<browser> with TurboViewer" shortcut to the Start menu that starts that profile with
#     the extension loaded (--load-extension, allowed in browsers that are not Google Chrome);
#   Google Chrome: shows the one-time "Load unpacked" steps (Chrome 137+ ignores --load-extension, and Windows allows silent installs
#     only for extensions listed in the Chrome Web Store, which is how apps like Bing install theirs).
# It also installs the updater helper (native\turboviewer-updater.ps1, run by Windows PowerShell through native messaging), so the
# extension's "Update now" button, plugin downloads (the feedback toolbar) and the safety copy of the history work without this command.
$ErrorActionPreference = 'Stop'
$repo = 'TurboNZL/turboviewer'
$data = Join-Path $env:LOCALAPPDATA 'TurboViewer'
$ext = Join-Path $data 'extension'

Write-Host 'TurboViewer installer'
$rel = Invoke-RestMethod -Uri "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'turboviewer-installer' }
$asset = $rel.assets | Where-Object { $_.name -like '*-extension.zip' } | Select-Object -First 1
if (-not $asset) { throw 'The latest release has no extension zip.' }
if (-not $asset.browser_download_url.StartsWith("https://github.com/$repo/releases/download/")) { throw 'Unexpected download address.' }
$zip = Join-Path $env:TEMP "turboviewer-$([guid]::NewGuid()).zip"
Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing
New-Item -ItemType Directory -Force -Path $ext | Out-Null
Expand-Archive -Path $zip -DestinationPath $ext -Force
Remove-Item $zip
$ver = (Get-Content (Join-Path $ext 'manifest.json') -Raw | ConvertFrom-Json).version
Write-Host "TurboViewer $ver is in $ext"

# the updater helper: the browser starts turboviewer-updater.cmd when the extension asks (Update now, plugin downloads, safety copy)
$host_ = 'com.turbonzl.turboviewer'
Copy-Item -Force (Join-Path $ext 'native\turboviewer-updater.ps1') (Join-Path $data 'turboviewer-updater.ps1')
Copy-Item -Force (Join-Path $ext 'native\turboviewer-updater.cmd') (Join-Path $data 'turboviewer-updater.cmd')
# since helper 7: the program that comes with the release, when it runs on this computer; the script is the fallback
$start = Join-Path $data 'turboviewer-updater.cmd'
$exe = Join-Path $data 'turboviewer-helper.exe'
if (Test-Path (Join-Path $ext 'native\turboviewer-helper.exe')) {
  try {
    if (Test-Path $exe) { Remove-Item -Force "$exe.old" -ErrorAction SilentlyContinue; Move-Item -Force $exe "$exe.old" }
    Copy-Item -Force (Join-Path $ext 'native\turboviewer-helper.exe') $exe
    & $exe --status | Out-Null
    if ($LASTEXITCODE -eq 0) { $start = $exe }
  } catch { }
}
$key = (Get-Content (Join-Path $ext 'manifest.json') -Raw | ConvertFrom-Json).key
$hash = [Security.Cryptography.SHA256]::Create().ComputeHash([Convert]::FromBase64String($key))
$id = -join ((-join ($hash[0..15] | ForEach-Object { '{0:x2}' -f $_ })).ToCharArray() | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_, 16)) })
$hostJson = Join-Path $data "$host_.json"
$hm = [ordered]@{ name = $host_; description = 'TurboViewer updater'; path = $start; type = 'stdio'; allowed_origins = @("chrome-extension://$id/") }
[IO.File]::WriteAllText($hostJson, ($hm | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
foreach ($r in 'Google\Chrome', 'Chromium', 'BraveSoftware\Brave-Browser', 'Microsoft\Edge', 'Vivaldi', 'Thorium') {
  $k = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey("Software\$r\NativeMessagingHosts\$host_")
  $k.SetValue('', $hostJson); $k.Close()
}
Write-Host "Updater helper registered (extension ID $id)."

$known = @(
  @{ Name = 'Brave'; Dir = "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data"; Exe = @("$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe", "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe") },
  @{ Name = 'Google Chrome'; Dir = "$env:LOCALAPPDATA\Google\Chrome\User Data"; Exe = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe") },
  @{ Name = 'Microsoft Edge'; Dir = "$env:LOCALAPPDATA\Microsoft\Edge\User Data"; Exe = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") },
  @{ Name = 'Vivaldi'; Dir = "$env:LOCALAPPDATA\Vivaldi\User Data"; Exe = @("$env:LOCALAPPDATA\Vivaldi\Application\vivaldi.exe") },
  @{ Name = 'Chromium'; Dir = "$env:LOCALAPPDATA\Chromium\User Data"; Exe = @("$env:LOCALAPPDATA\Chromium\Application\chrome.exe") }
)
$list = @()
foreach ($b in $known) {
  $ls = Join-Path $b.Dir 'Local State'
  if (-not (Test-Path $ls)) { continue }
  $cache = $null
  try { $cache = (Get-Content $ls -Raw | ConvertFrom-Json).profile.info_cache } catch { }
  $keys = if ($cache) { $cache.PSObject.Properties.Name } else { @('Default') }
  foreach ($k in $keys) {
    $label = if ($cache -and $cache.$k.name) { $cache.$k.name } else { $k }
    $exe = $b.Exe | Where-Object { Test-Path $_ } | Select-Object -First 1
    $list += [pscustomobject]@{ Browser = $b.Name; Dir = $b.Dir; Key = $k; Label = $label; Exe = $exe }
  }
}
if (-not $list) { Write-Host 'No Chromium-based browser profile was found. Start your browser once, then run this again.'; return }

Write-Host ''
Write-Host 'Which browser profiles should have TurboViewer?'
for ($i = 0; $i -lt $list.Count; $i++) { Write-Host ("  {0}) {1}: {2}" -f ($i + 1), $list[$i].Browser, $list[$i].Label) }
$picks = Read-Host 'Numbers separated by spaces [1]'
if (-not $picks) { $picks = '1' }
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'TurboViewer'
New-Item -ItemType Directory -Force -Path $menu | Out-Null
foreach ($n in ($picks -split '\s+' | Where-Object { $_ })) {
  $p = $list[[int]$n - 1]
  if (-not $p) { Write-Host "No profile number $n."; continue }
  if ($p.Browser -eq 'Google Chrome' -or -not $p.Exe) {
    Write-Host ''
    Write-Host "$($p.Browser) ($($p.Label)): this one step is yours, once:"
    Write-Host '  1. In that profile open the extensions page (chrome://extensions) and switch on Developer mode.'
    Write-Host "  2. Press 'Load unpacked' and choose $ext"
    continue
  }
  $lnk = Join-Path $menu ("{0} with TurboViewer ({1}).lnk" -f $p.Browser, ($p.Label -replace '[\\/:*?"<>|]', ''))
  $sh = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
  $sh.TargetPath = $p.Exe
  $sh.Arguments = "--user-data-dir=`"$($p.Dir)`" --profile-directory=`"$($p.Key)`" --load-extension=`"$ext`""
  $sh.Save()
  Write-Host ''
  Write-Host "$($p.Browser) ($($p.Label)): added '$([IO.Path]::GetFileNameWithoutExtension($lnk))' to the Start menu."
  Write-Host "  Close $($p.Browser) completely first: the extension is loaded only when the browser starts from this shortcut."
}
Write-Host ''
Write-Host 'Done. Open youtube.com: it is TurboViewer. Updates: press Update now in TurboViewer (Settings, This extension), or run this command again.'
