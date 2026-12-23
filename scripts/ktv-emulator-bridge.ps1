param(
  [switch]$Watch,
  [switch]$NoRestart
)

$ErrorActionPreference = 'Continue'
$PackageName = 'cn.toside.music.mobile'
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$proxyScript = Join-Path $scriptDir 'ktv-emulator-bridge-proxy.js'

# host listen port <- emulator console redir target port -> emulator guest port
$PortMappings = @(
  @{ Host = 8765; Target = 18765; Guest = 8765 },
  @{ Host = 8766; Target = 18766; Guest = 8766 },
  @{ Host = 8767; Target = 18767; Guest = 8767 }
)

function Write-Log([string]$message) {
  Write-Host ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $message)
}

function Get-SdkPath {
  $candidates = @()
  if ($env:ANDROID_HOME) { $candidates += $env:ANDROID_HOME }
  if ($env:ANDROID_SDK_ROOT) { $candidates += $env:ANDROID_SDK_ROOT }
  $candidates += (Join-Path $env:LOCALAPPDATA 'Android\Sdk')
  foreach ($dir in $candidates) {
    if ($dir -and (Test-Path (Join-Path $dir 'platform-tools\adb.exe'))) { return $dir }
  }
  $adbCmd = Get-Command adb.exe -ErrorAction SilentlyContinue
  if ($adbCmd) {
    $sdk = Split-Path -Parent (Split-Path -Parent $adbCmd.Source)
    if (Test-Path (Join-Path $sdk 'platform-tools\adb.exe')) { return $sdk }
  }
  throw 'Android SDK not found. Set ANDROID_HOME or install Android Studio SDK.'
}

function Get-HostLanIp {
  try {
    $routes = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue |
      Where-Object { $_.NextHop -and $_.NextHop -ne '0.0.0.0' } |
      Sort-Object @{ Expression = { [int]$_.RouteMetric + [int]$_.InterfaceMetric } }
    foreach ($route in $routes) {
      $addrs = Get-NetIPAddress -InterfaceIndex $route.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
      foreach ($addr in $addrs) {
        $ip = $addr.IPAddress
        if ($ip -and $ip -notlike '127.*' -and $ip -notlike '169.254.*') { return $ip }
      }
    }
  } catch {}
  try {
    $addrs = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike '127.*' -and
        $_.IPAddress -notlike '169.254.*' -and
        $_.InterfaceAlias -notlike '*vEthernet*' -and
        $_.InterfaceAlias -notlike '*Loopback*'
      }
    foreach ($addr in $addrs) {
      if ($addr.IPAddress) { return $addr.IPAddress }
    }
  } catch {}
  throw 'No LAN IPv4 address found.'
}

function Get-EmulatorSerials([string]$adb) {
  $result = @()
  try {
    $output = & $adb devices 2>$null
    foreach ($line in $output) {
      if ($line -match '^(emulator-\d+)\s+device$') { $result += $Matches[1] }
    }
  } catch {}
  return $result
}

function Wait-EmulatorReady([string]$adb, [string]$serial) {
  for ($i = 0; $i -lt 120; $i++) {
    $state = (& $adb -s $serial get-state 2>$null) -join ''
    if ($state.Trim() -eq 'device') {
      $boot = (& $adb -s $serial shell getprop sys.boot_completed 2>$null) -join ''
      if ($boot.Trim() -eq '1') { return $true }
    }
    Start-Sleep -Seconds 1
  }
  return $false
}

function Ensure-Proxy {
  $nodeCmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $nodeCmd) { throw 'node.exe not found. Cannot start the bridge proxy.' }
  if (-not (Test-Path $proxyScript)) { throw "Bridge proxy script not found: $proxyScript" }
  foreach ($mapping in $PortMappings) {
    $listenPort = [int]$mapping.Host
    $targetPort = [int]$mapping.Target
    try {
      $listening = Get-NetTCPConnection -LocalPort $listenPort -State Listen -ErrorAction SilentlyContinue
      if ($listening) { continue }
    } catch {}
    $outLog = Join-Path $env:TEMP "ktv-emulator-bridge-proxy-$listenPort.out.log"
    $errLog = Join-Path $env:TEMP "ktv-emulator-bridge-proxy-$listenPort.err.log"
    $args = @("`"$proxyScript`"", "$listenPort", "$targetPort")
    Start-Process -FilePath $nodeCmd.Source -ArgumentList $args -WindowStyle Hidden -RedirectStandardOutput $outLog -RedirectStandardError $errLog | Out-Null
    $started = $false
    for ($i = 0; $i -lt 20; $i++) {
      Start-Sleep -Milliseconds 250
      try {
        if (Get-NetTCPConnection -LocalPort $listenPort -State Listen -ErrorAction SilentlyContinue) {
          $started = $true
          break
        }
      } catch {}
    }
    if ($started) {
      Write-Log "Bridge proxy ready: 0.0.0.0:$listenPort -> 127.0.0.1:$targetPort"
    } else {
      Write-Log "Bridge proxy failed to start on port $listenPort"
    }
  }
}

function Set-EmulatorLanAlias([string]$adb, [string]$serial, [string]$hostIp) {
  $id = (& $adb -s $serial shell id 2>$null) -join ''
  if ($id -notmatch 'uid=0') {
    & $adb -s $serial root 2>$null | Out-Null
    Start-Sleep -Milliseconds 1500
    & $adb -s $serial wait-for-device 2>$null | Out-Null
  }
  for ($i = 0; $i -lt 20; $i++) {
    $id = (& $adb -s $serial shell id 2>$null) -join ''
    if ($id -match 'uid=0') { break }
    Start-Sleep -Milliseconds 500
  }
  $shellCmd = "for dev in hwsim0 wlan0; do if ip link show `$dev >/dev/null 2>&1; then ip link set `$dev up; ip addr replace $hostIp/24 dev `$dev; fi; done; ip addr show hwsim0 2>/dev/null | grep 'inet '; ip addr show wlan0 2>/dev/null | grep 'inet '"
  $ipResult = (& $adb -s $serial shell $shellCmd 2>&1) -join "`n"
  if ($ipResult -notmatch [regex]::Escape($hostIp)) {
    throw "Failed to set emulator LAN alias: $ipResult"
  }
}

function Set-EmulatorPortRedir([string]$adb, [string]$serial) {
  foreach ($mapping in $PortMappings) {
    $targetPort = [int]$mapping.Target
    $guestPort = [int]$mapping.Guest
    # avd 控制台端口重定向在并发连接下会重置连接，统一使用 adb forward
    & $adb -s $serial emu redir del "tcp:$targetPort" 2>$null | Out-Null
    & $adb -s $serial forward --remove "tcp:$targetPort" 2>$null | Out-Null
    $forward = (& $adb -s $serial forward "tcp:$targetPort" "tcp:$guestPort" 2>&1) -join ' '
    if ($LASTEXITCODE -ne 0) {
      Write-Log "Port forward failed: $targetPort -> $guestPort ($forward)"
    }
  }
}

function Restart-MusicApp([string]$adb, [string]$serial) {
  $pkgList = (& $adb -s $serial shell pm list packages $PackageName 2>$null) -join ''
  if ($pkgList -notmatch [regex]::Escape($PackageName)) { return }
  & $adb -s $serial shell am force-stop $PackageName 2>$null | Out-Null
  Start-Sleep -Milliseconds 800
  & $adb -s $serial shell am start -n "$PackageName/.MainActivity" 2>$null | Out-Null
  Write-Log 'App restarted to refresh LAN feature addresses'
}

function Apply-Bridge([string]$adb, [string]$serial, [string]$hostIp, [bool]$restartApp) {
  Write-Log "Emulator $serial connected, applying LAN bridge IP $hostIp"
  Set-EmulatorLanAlias $adb $serial $hostIp
  Set-EmulatorPortRedir $adb $serial
  Write-Log "Port forwards ready: 8765 (remote), 8766 (APK), 8767 (KTV) -> emulator (host $hostIp)"
  if ($restartApp) {
    Restart-MusicApp $adb $serial
    Start-Sleep -Seconds 4
  }
  try {
    $res = Invoke-WebRequest -Uri "http://${hostIp}:8767/" -UseBasicParsing -TimeoutSec 5
    if ($res.StatusCode -eq 200) {
      Write-Log "Verified: http://${hostIp}:8767/ is reachable (phone ordering page)"
    }
  } catch {
    Write-Log "Note: http://${hostIp}:8767/ is not reachable yet (app may not be in Big Screen or KTV mode)"
  }
  try {
    $res = Invoke-WebRequest -Uri "http://${hostIp}:8765/" -UseBasicParsing -TimeoutSec 5
    if ($res.StatusCode -eq 200) {
      Write-Log "Verified: http://${hostIp}:8765/ is reachable (phone remote control page)"
    }
  } catch {
    Write-Log "Note: http://${hostIp}:8765/ is not reachable yet (enable Phone Remote Control in settings)"
  }
}

$sdk = Get-SdkPath
$adb = Join-Path $sdk 'platform-tools\adb.exe'
$hostIp = Get-HostLanIp
Ensure-Proxy
Write-Log "Host LAN IP: $hostIp; bridged ports: 8765/8766/8767"

if (-not $Watch) {
  $serials = @(Get-EmulatorSerials $adb)
  if ($serials.Count -eq 0) {
    Write-Log 'No running emulator found. Start an Android emulator first (or use -Watch).'
    exit 1
  }
  $restart = -not $NoRestart
  foreach ($serial in $serials) {
    if (-not (Wait-EmulatorReady $adb $serial)) {
      Write-Log "Emulator $serial did not finish booting, skipped"
      continue
    }
    Apply-Bridge $adb $serial $hostIp $restart
  }
  exit 0
}

Write-Log 'Watch mode started: bridge will be applied automatically when the emulator starts or restarts'
$applied = @{}
$proxyCheckCounter = 0
while ($true) {
  try {
    $proxyCheckCounter++
    if ($proxyCheckCounter -ge 5) {
      $proxyCheckCounter = 0
      Ensure-Proxy
    }
    $serials = @(Get-EmulatorSerials $adb)
    if ($serials.Count -eq 0) {
      if ($applied.Count -gt 0) {
        Write-Log 'Emulator disconnected, waiting for reconnection...'
        $applied = @{}
      }
    } else {
      foreach ($serial in $serials) {
        if ($applied.ContainsKey($serial)) { continue }
        if (Wait-EmulatorReady $adb $serial) {
          try {
            Apply-Bridge $adb $serial $hostIp (-not $NoRestart)
            $applied[$serial] = $true
          } catch {
            Write-Log "Bridge apply failed, retrying: $($_.Exception.Message)"
          }
        }
      }
      $newApplied = @{}
      foreach ($serial in $serials) {
        if ($applied.ContainsKey($serial)) { $newApplied[$serial] = $true }
      }
      $applied = $newApplied
    }
  } catch {
    Write-Log "Watch error: $($_.Exception.Message)"
  }
  Start-Sleep -Seconds 2
}
