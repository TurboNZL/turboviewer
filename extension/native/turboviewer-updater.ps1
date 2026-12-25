# TurboViewer updater for Windows: the same helper as turboviewer-updater.py (Linux), in Windows PowerShell 5.1, which every
# Windows 10 and 11 has. The browser starts it through native messaging (turboviewer-updater.cmd) when the extension's page asks:
# "Update now", downloaded plugins (the feedback toolbar is one) and the safety copy of the history.
# It only ever downloads the latest release of TurboNZL/turboviewer from GitHub over HTTPS, checks the zip is a TurboViewer release
# of that version, and writes it into %LOCALAPPDATA%\TurboViewer\extension. It never takes a URL or a path from the browser.
# Not on Windows (yet): the network search for the phone and the QR listener (pair by typing the phone's address instead).
#
# Run by hand:  powershell -ExecutionPolicy Bypass -File turboviewer-updater.ps1 -Update   (install the latest release now)
#               powershell -ExecutionPolicy Bypass -File turboviewer-updater.ps1 -Status
param([switch]$Update, [switch]$Status, [switch]$Id)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$HelperVersion = 5
$Repo = 'TurboNZL/turboviewer'
$Api = "https://api.github.com/repos/$Repo/releases/latest"
$Name = 'TurboViewer'
$MaxBytes = 20000000
$Chunk = 400000
$DataDir = Join-Path $env:LOCALAPPDATA 'TurboViewer'
$ExtDir = Join-Path $DataDir 'extension'
$HistDir = Join-Path $DataDir 'history'
$Latest = 'turboviewer-history.json'

Add-Type -AssemblyName System.IO.Compression
# JSON: Windows PowerShell 5.1's ConvertFrom-Json stops at about 2 MB (a history backup is far larger), so 5.1 uses .NET's serializer
# with no limit; PowerShell 7 (no System.Web there) uses its own cmdlets, which have none.
$Json = $null
try {
  Add-Type -AssemblyName System.Web.Extensions
  $Json = New-Object System.Web.Script.Serialization.JavaScriptSerializer
  $Json.MaxJsonLength = [int]::MaxValue
  $Json.RecursionLimit = 256
} catch { $Json = $null }
function From-Json([string]$text) {
  if ($Json) { return $Json.DeserializeObject($text) }
  return ConvertFrom-Json -InputObject $text -AsHashtable -Depth 256 -NoEnumerate
}
function To-Json($obj) {
  if ($Json) { return $Json.Serialize($obj) }
  return ConvertTo-Json -InputObject $obj -Depth 32 -Compress
}
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$Utf8 = New-Object System.Text.UTF8Encoding($false)

# ---- versions and releases (same rules as src/core/update.ts) ----
function Parse-Version([string]$v) {
  if ($null -eq $v) { return $null }
  $v = $v.Trim()
  if ($v -notmatch '^v?\d+(\.\d+){0,3}$') { return $null }
  return ,([int[]]($v.TrimStart('v').Split('.')))
}
function Test-Newer([string]$candidate, [string]$current) {
  $a = Parse-Version $candidate; $b = Parse-Version $current
  if (-not $a -or -not $b) { return $false }
  $n = [Math]::Max($a.Count, $b.Count)
  for ($i = 0; $i -lt $n; $i++) {
    $x = 0; $y = 0
    if ($i -lt $a.Count) { $x = $a[$i] }
    if ($i -lt $b.Count) { $y = $b[$i] }
    if ($x -ne $y) { return $x -gt $y }
  }
  return $false
}
function Parse-Release($j) {
  if (-not ($j -is [System.Collections.IDictionary]) -or -not ($j['tag_name'] -is [string]) -or $j['draft'] -or $j['prerelease'] -or -not (Parse-Version $j['tag_name'])) { return $null }
  $version = $j['tag_name'].Trim().TrimStart('v')
  $want = "turboviewer-$version-extension.zip"
  $url = $null
  foreach ($a in @($j['assets'])) {
    if ($a -and $a['name'] -eq $want -and ([string]$a['browser_download_url']).StartsWith('https://github.com/')) { $url = $a['browser_download_url']; break }
  }
  return @{ version = $version; zip_url = $url }
}
function Get-Bytes([string]$url, [int]$limit = $MaxBytes) {
  $req = [Net.HttpWebRequest]::Create($url)
  $req.UserAgent = "turboviewer-updater/$HelperVersion"
  if ($url -like 'https://api.github.com/*') { $req.Accept = 'application/vnd.github+json' } else { $req.Accept = '*/*' }
  $req.Timeout = 60000
  $res = $req.GetResponse()
  try {
    if ($res.ResponseUri.Scheme -ne 'https') { throw 'The download was redirected away from HTTPS.' }
    $s = $res.GetResponseStream(); $ms = New-Object IO.MemoryStream; $buf = New-Object byte[] 65536
    while (($n = $s.Read($buf, 0, $buf.Length)) -gt 0) {
      $ms.Write($buf, 0, $n)
      if ($ms.Length -gt $limit) { throw 'The download is larger than expected.' }
    }
    return ,$ms.ToArray()
  } finally { $res.Close() }
}

# ---- checking a release zip ----
function Test-SafePath([string]$p) {
  if (-not $p -or $p.StartsWith('/') -or $p.Contains('\') -or $p -match '^[A-Za-z]:' -or ($p.Split('/') | Where-Object { $_ -eq '' -or $_ -eq '.' -or $_ -eq '..' })) {
    throw "The download holds a file name that is not allowed ($p)."
  }
  return $p
}
function Get-Plan([byte[]]$zipBytes, [string]$expected) {
  try { $z = New-Object IO.Compression.ZipArchive((New-Object IO.MemoryStream(,$zipBytes)), [IO.Compression.ZipArchiveMode]::Read) } catch { throw 'The download is not a zip.' }
  $files = New-Object 'System.Collections.Generic.List[object]'; $total = 0
  foreach ($e in $z.Entries) {
    if ($e.FullName.EndsWith('/')) { continue }
    $total += $e.Length
    if ($total -gt 4 * $MaxBytes) { throw 'The download unpacks to more than expected.' }
    $p = Test-SafePath $e.FullName
    $s = $e.Open(); $ms = New-Object IO.MemoryStream; $s.CopyTo($ms); $s.Close()
    $files.Add(@{ path = $p; data = $ms.ToArray() })
  }
  $have = @{}; foreach ($f in $files) { $have[$f.path] = $f.data }
  if (-not $have.ContainsKey('manifest.json')) { throw 'The download is not a TurboViewer release (no manifest.json).' }
  try { $m = (From-Json ($Utf8.GetString($have['manifest.json']))) } catch { throw 'The downloaded manifest.json is damaged.' }
  if ($m['name'] -ne $Name) { throw "The download is for `"$($m['name'])`", not $Name." }
  if ($m['version'] -ne $expected) { throw "Expected version $expected but the download is $($m['version'])." }
  $needed = @('stats.html', 'stats.js')
  if ($m['background'] -and $m['background']['service_worker']) { $needed += $m['background']['service_worker'] }
  foreach ($c in @($m['content_scripts'])) { if ($c) { foreach ($js in @($c['js'])) { if ($js) { $needed += $js } } } }
  $missing = @($needed | Where-Object { -not $have.ContainsKey($_) })
  if ($missing.Count) { throw "The download is incomplete (missing $($missing -join ', '))." }
  return ,$files
}

function Write-Atomic([string]$path, [byte[]]$data) {
  $dir = Split-Path -Parent $path
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $tmp = Join-Path $dir ('.tv-' + [guid]::NewGuid().ToString('N'))
  try {
    [IO.File]::WriteAllBytes($tmp, $data)
    if (Test-Path -LiteralPath $path) { [IO.File]::Replace($tmp, $path, [NullString]::Value) } else { [IO.File]::Move($tmp, $path) }
  } finally { if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force } }
}
function Get-FolderVersion([string]$folder) {
  $p = Join-Path $folder 'manifest.json'
  if (-not (Test-Path -LiteralPath $p)) {
    if ((Test-Path -LiteralPath $folder) -and (Get-ChildItem -LiteralPath $folder -Force | Select-Object -First 1)) { throw "$folder has files but no manifest.json; not touching it." }
    return ''
  }
  $m = (From-Json ([IO.File]::ReadAllText($p, $Utf8)))
  if ($m['name'] -ne $Name) { throw "$folder holds `"$($m['name'])`", not $Name." }
  return [string]$m['version']
}
function Update-Self([string]$folder) {
  # a release can carry a newer copy of this helper; it replaces the installed one (PowerShell has already read this file)
  # since helper 7 a Rust program comes with the release and does all of this and more: the browser is told to start that one from now on
  $exe = Join-Path $folder 'native\turboviewer-helper.exe'; $mine = Join-Path $DataDir 'turboviewer-helper.exe'; $hostJson = Join-Path $DataDir 'com.turbonzl.turboviewer.json'
  if ((Test-Path -LiteralPath $exe) -and (Test-Path -LiteralPath $hostJson)) {
    try {
      Write-Atomic $mine ([IO.File]::ReadAllBytes($exe))
      & $mine --status | Out-Null
      if ($LASTEXITCODE -eq 0) {
        $h = From-Json ([IO.File]::ReadAllText($hostJson, $Utf8))
        Write-Atomic $hostJson ($Utf8.GetBytes((ConvertTo-Json ([ordered]@{ name = $h['name']; description = $h['description']; path = $mine; type = 'stdio'; allowed_origins = @($h['allowed_origins']) }))))
        return
      }
    } catch { }
  }
  $new = Join-Path $folder 'native\turboviewer-updater.ps1'
  $me = $PSCommandPath
  if (-not (Test-Path -LiteralPath $new) -or -not $me -or ((Resolve-Path -LiteralPath $new).Path -eq $me)) { return }
  $data = [IO.File]::ReadAllBytes($new)
  if ([Convert]::ToBase64String($data) -eq [Convert]::ToBase64String([IO.File]::ReadAllBytes($me))) { return }
  Write-Atomic $me $data
}
function Install-Latest([string]$folder, [scriptblock]$step) {
  & $step 'Checking the extension folder...'
  $current = Get-FolderVersion $folder
  & $step 'Asking GitHub for the latest release...'
  $rel = Parse-Release (From-Json ($Utf8.GetString((Get-Bytes $Api 1000000))))
  if (-not $rel) { throw 'GitHub has no usable TurboViewer release right now.' }
  if ($current -and -not (Test-Newer $rel.version $current)) { return @{ version = $current; installed = $false } }
  if (-not $rel.zip_url) { throw "Release $($rel.version) has no extension zip." }
  & $step "Downloading $($rel.version)..."
  $data = Get-Bytes $rel.zip_url
  & $step 'Checking the download...'
  $files = Get-Plan $data $rel.version
  & $step "Writing $($files.Count) files..."
  # every file but the manifest first, the manifest last: a failure half way leaves the old version in place
  foreach ($f in ($files | Sort-Object { $_.path -eq 'manifest.json' })) { Write-Atomic (Join-Path $folder ($f.path -replace '/', '\')) $f.data }
  try { Update-Self $folder } catch { }
  return @{ version = $rel.version; installed = $true }
}

# ---- the safety copy of the history ----
function Get-Count([string]$path) {
  try { $j = (From-Json ([IO.File]::ReadAllText($path, $Utf8))); return @(@($j['watches']).Count, (Get-Item -LiteralPath $path).LastWriteTimeUtc) } catch { return @(0, $null) }
}
function Remove-Old([string]$folder, [string]$prefix, [int]$keep) {
  $names = @(Get-ChildItem -LiteralPath $folder -Filter "$prefix*.json" | Sort-Object Name)
  if ($names.Count -gt $keep) { $names[0..($names.Count - $keep - 1)] | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue } }
}
function Save-Mirror([string]$text) {
  try { $j = (From-Json $text) } catch { throw 'The safety copy is not valid JSON.' }
  if (-not ($j -is [System.Collections.IDictionary]) -or $j['format'] -ne 'turboviewer-backup' -or $null -eq $j['watches']) { throw 'That is not a TurboViewer backup.' }
  $n = @($j['watches']).Count
  if ($n -eq 0) { return @{ saved = $false; reason = 'empty' } }
  New-Item -ItemType Directory -Force -Path $HistDir | Out-Null
  $latest = Join-Path $HistDir $Latest
  $old = (Get-Count $latest)[0]
  if ($old -and $n -lt $old * 0.8) {
    Write-Atomic (Join-Path $HistDir ("turboviewer-history-shrunk-{0}.json" -f [DateTimeOffset]::UtcNow.ToUnixTimeSeconds())) ([IO.File]::ReadAllBytes($latest))
    Remove-Old $HistDir 'turboviewer-history-shrunk-' 3
  }
  $bytes = $Utf8.GetBytes($text)
  Write-Atomic $latest $bytes
  $day = Join-Path $HistDir ("turboviewer-history-{0}.json" -f (Get-Date -Format 'yyyy-MM-dd'))
  if (-not (Test-Path -LiteralPath $day)) { Write-Atomic $day $bytes; Remove-Old $HistDir 'turboviewer-history-2' 14 }
  return @{ saved = $true; count = $n }
}
function Get-Peek {
  $c = Get-Count (Join-Path $HistDir $Latest)
  $at = 0; if ($c[1]) { $at = [int64](([DateTimeOffset]$c[1]).ToUnixTimeMilliseconds()) }
  return @{ type = 'history'; count = $c[0]; at = $at; folder = $HistDir }
}

# ---- plugins downloaded on the extension's page: written into <extension>\plugins\dl\<id>\ ----
function Get-PluginDir([string]$folder, $id) {
  if (-not ($id -is [string]) -or $id -cnotmatch '^[a-z0-9][a-z0-9-]{0,39}$') { throw 'That plugin name is not allowed.' }
  return Join-Path $folder "plugins\dl\$id"
}
function Save-Plugin([string]$folder, $id, $manifest, $code) {
  $where = Get-PluginDir $folder $id
  if (-not (Test-Path -LiteralPath (Join-Path $folder 'manifest.json'))) { throw "$Name is not installed in $folder yet. Install it with the one-command installer first." }
  if (-not ($manifest -is [string]) -or $manifest.Length -gt 100000) { throw "The plugin's description is missing or too large." }
  try { $m = (From-Json $manifest) } catch { throw "The plugin's description is not JSON." }
  if (-not ($m -is [System.Collections.IDictionary]) -or $m['id'] -ne $id) { throw "The plugin's description names another plugin." }
  if (-not ($code -is [string]) -or -not $code -or $Utf8.GetByteCount($code) -gt 5MB) { throw "The plugin's code is missing or larger than 5 MB." }
  Write-Atomic (Join-Path $where 'index.js') ($Utf8.GetBytes($code))
  Write-Atomic (Join-Path $where 'plugin.json') ($Utf8.GetBytes($manifest))
}
function Remove-Plugin([string]$folder, $id) {
  $where = Get-PluginDir $folder $id
  foreach ($n in 'index.js', 'plugin.json') { Remove-Item -LiteralPath (Join-Path $where $n) -Force -ErrorAction SilentlyContinue }
  if ((Test-Path -LiteralPath $where) -and -not (Get-ChildItem -LiteralPath $where -Force | Select-Object -First 1)) { Remove-Item -LiteralPath $where -Force }
}

function Get-BrowserName {
  # which browser started this helper, from the parent processes' program names; only a known name, never a path
  $known = @(@('helium', 'Helium'), @('thorium', 'Thorium'), @('cromite', 'Cromite'), @('brave', 'Brave'), @('vivaldi', 'Vivaldi'), @('opera', 'Opera'), @('msedge', 'Edge'), @('chromium', 'Chromium'), @('chrome', 'Chrome'))
  try {
    $p = $PID
    for ($i = 0; $i -lt 4; $i++) {
      $proc = Get-CimInstance Win32_Process -Filter "ProcessId=$p" -ErrorAction Stop
      if (-not $proc) { break }
      $exe = ([string]$proc.ExecutablePath).ToLower()
      foreach ($k in $known) { if ($i -gt 0 -and $exe.Contains($k[0])) { return $k[1] } }
      $p = $proc.ParentProcessId
    }
  } catch { }
  return ''
}
function Get-Status {
  $v = ''
  try { $v = Get-FolderVersion $ExtDir } catch { $v = "unknown ($($_.Exception.Message))" }
  return @{ type = 'hello'; helper = $HelperVersion; folder = $ExtDir; version = $v; distro = ''; os = 'windows'; browser = (Get-BrowserName) }
}

# ---- native messaging: 4-byte length (native order), then UTF-8 JSON, both ways ----
$StdIn = [Console]::OpenStandardInput()
$StdOut = [Console]::OpenStandardOutput()
function Read-Exactly([int]$n) {
  $buf = New-Object byte[] $n; $got = 0
  while ($got -lt $n) { $r = $StdIn.Read($buf, $got, $n - $got); if ($r -le 0) { return $null }; $got += $r }
  return ,$buf
}
function Read-Message {
  $head = Read-Exactly 4
  if ($null -eq $head) { return $null }
  $n = [BitConverter]::ToUInt32($head, 0)
  if ($n -gt 400000000) { throw 'Message too large.' }
  $body = Read-Exactly ([int]$n)
  if ($null -eq $body) { return $null }
  return (From-Json ($Utf8.GetString($body)))
}
function Send($msg) {
  $b = $Utf8.GetBytes((To-Json $msg))
  $StdOut.Write([BitConverter]::GetBytes([uint32]$b.Length), 0, 4)
  $StdOut.Write($b, 0, $b.Length)
  $StdOut.Flush()
}
function Send-Error($e) {
  $m = $e.Exception.Message; if (-not $m) { $m = 'The helper failed.' }
  Send @{ type = 'error'; msg = $m }
}

function Serve {
  while ($true) {
    $msg = Read-Message
    if ($null -eq $msg) { return }
    $kind = $null; if ($msg -is [System.Collections.IDictionary]) { $kind = $msg['type'] }
    switch ($kind) {
      'hello' { Send (Get-Status) }
      'install' {
        try { $r = Install-Latest $ExtDir { param($m) Send @{ type = 'step'; msg = $m } }; Send @{ type = 'done'; version = $r.version; installed = $r.installed; folder = $ExtDir } }
        catch { Send-Error $_ }
      }
      'mirror' { try { $r = Save-Mirror ([string]$msg['json']); $r['type'] = 'mirrored'; Send $r } catch { Send-Error $_ } }
      'peek' { Send (Get-Peek) }
      'fetch' {
        try {
          $text = [IO.File]::ReadAllText((Join-Path $HistDir $Latest), $Utf8)
          $parts = [Math]::Max(1, [Math]::Ceiling($text.Length / $Chunk))
          for ($i = 0; $i -lt $parts; $i++) { Send @{ type = 'chunk'; i = $i; of = $parts; data = $text.Substring($i * $Chunk, [Math]::Min($Chunk, $text.Length - $i * $Chunk)) } }
          Send @{ type = 'fetched'; chunks = $parts }
        } catch { Send-Error $_ }
      }
      'plugin-put' { try { Save-Plugin $ExtDir $msg['id'] $msg['manifest'] $msg['code']; Send @{ type = 'plugin-saved'; id = $msg['id']; folder = $ExtDir } } catch { Send-Error $_ } }
      'plugin-drop' { try { Remove-Plugin $ExtDir $msg['id']; Send @{ type = 'plugin-dropped'; id = $msg['id'] } } catch { Send-Error $_ } }
      { $_ -in 'discover', 'listen' } { Send @{ type = 'error'; msg = 'Searching the network for your phone is not on Windows yet: type the address the phone shows.' } }
      'unlisten' { Send @{ type = 'stopped' } }
      default { Send @{ type = 'error'; msg = 'Unknown request.' } }
    }
  }
}

if ($Update) {
  try { $r = Install-Latest $ExtDir { param($m) [Console]::Error.WriteLine($m) } } catch { [Console]::Error.WriteLine("Update failed: $($_.Exception.Message)"); exit 1 }
  if ($r.installed) { [Console]::Out.WriteLine("Installed $($r.version) into $ExtDir.") } else { [Console]::Out.WriteLine("Already up to date ($($r.version)).") }
  exit 0
}
if ($Status) { [Console]::Out.WriteLine((To-Json (Get-Status))); exit 0 }
if ($Id) {
  # the extension ID the browser gives the folder's manifest key: first 128 bits of SHA-256 of the key, as letters a to p
  $key = (From-Json ([IO.File]::ReadAllText((Join-Path $ExtDir 'manifest.json'), $Utf8)))['key']
  $h = [Security.Cryptography.SHA256]::Create().ComputeHash([Convert]::FromBase64String($key))
  [Console]::Out.WriteLine((-join ($h[0..15] | ForEach-Object { '{0:x2}' -f $_ } | ForEach-Object { $_.ToCharArray() } | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_, 16)) })))
  exit 0
}
Serve
