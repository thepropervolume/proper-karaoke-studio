param(
    [string]$OutputDirectory = "release",
    [string]$PreviousInstaller
)

$ErrorActionPreference = 'Stop'

function Get-StudioRegistryKey([string]$Scope, [string]$Subkey) {
    $hive = if ($Scope -eq 'Machine') { [Microsoft.Win32.RegistryHive]::LocalMachine } else { [Microsoft.Win32.RegistryHive]::CurrentUser }
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, [Microsoft.Win32.RegistryView]::Registry64)
    try { return $base.OpenSubKey($Subkey) }
    finally { $base.Dispose() }
}

function Get-StudioPathValue([string]$Scope) {
    $subkey = if ($Scope -eq 'Machine') { 'SYSTEM\CurrentControlSet\Control\Session Manager\Environment' } else { 'Environment' }
    $key = Get-StudioRegistryKey $Scope $subkey
    if ($null -eq $key) { return @{ Value = $null; Kind = $null } }
    try {
        $value = $key.GetValue('Path', $null, [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
        $kind = if ($null -ne $value) { $key.GetValueKind('Path') } else { $null }
        return @{ Value = $value; Kind = $kind }
    }
    finally { $key.Dispose() }
}

function Invoke-StudioInstaller([string]$File, [string]$Arguments) {
    $process = Start-Process -FilePath $File -ArgumentList $Arguments -WindowStyle Hidden -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "Studio installer command failed with exit code $($process.ExitCode): $File" }
}

function Assert-StudioPath([string]$Scope, [hashtable]$Expected) {
    $actual = Get-StudioPathValue $Scope
    if ($actual.Value -cne $Expected.Value -or $actual.Kind -ne $Expected.Kind) {
        throw "The $Scope PATH value or registry type differs from its expected state."
    }
}

function Get-StudioStartMenu([string]$Scope) {
    $programsFolder = if ($Scope -eq 'Machine') { 'CommonPrograms' } else { 'Programs' }
    return $shell.NameSpace([Environment]::GetFolderPath($programsFolder))
}

function Get-StudioRegisteredShortcutName([string]$Scope) {
    $key = Get-StudioRegistryKey $Scope $identity
    if ($null -eq $key) { throw "The $Scope installation is missing its upgrade identity." }
    try { return $key.GetValue('ShortcutName') }
    finally { $key.Dispose() }
}

function Assert-StudioStartShortcut([string]$Scope, [string]$ApplicationFolder, [string]$ShortcutName) {
    $shortcut = (Get-StudioStartMenu $Scope).ParseName("$ShortcutName.lnk")
    $target = Join-Path $ApplicationFolder "$executableName.exe"
    if ($null -eq $shortcut -or
        $shortcut.ExtendedProperty('System.AppUserModel.ID') -cne $package.build.appId -or
        $shortcut.ExtendedProperty('System.Link.TargetParsingPath') -ne $target) {
        throw "The $Scope Start shortcut does not match the installed executable or its pin identity."
    }
}

function Assert-StudioInstalledApp([string]$Scope) {
    $key = Get-StudioRegistryKey $Scope $uninstallIdentity
    if ($null -eq $key) { throw "Studio is missing its $Scope Installed apps entry." }
    try {
        if ($key.GetValue('DisplayName') -cne $package.build.productName -or
            $key.GetValue('DisplayVersion') -cne $package.version) {
            throw "The $Scope Installed apps entry must list the product name and version separately."
        }
    }
    finally { $key.Dispose() }
}

$package = Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json
$expectedDownloader = node --input-type=module -e "import { ytDlpVersion } from './scripts/package-ytdlp.mjs'; console.log(ytDlpVersion);"
if ($LASTEXITCODE -ne 0 -or !$expectedDownloader) { throw 'Could not read the bundled yt-dlp version pin.' }
$productName = $package.build.productName
$executableName = $package.build.win.executableName
if (-not $executableName) { $executableName = $productName }
$shortcutName = $package.build.nsis.shortcutName
if (-not $shortcutName) { $shortcutName = $productName }
$installer = (Resolve-Path -LiteralPath (Join-Path $OutputDirectory "$productName Setup $($package.version).exe")).Path
$firstInstaller = if ($PreviousInstaller) { (Resolve-Path -LiteralPath $PreviousInstaller).Path } else { $installer }
$uninstallerName = "Uninstall $executableName.exe"
$installerGuid = '321faa76-60f3-5c20-8c07-0637c3638748'
$identity = "Software\$installerGuid"
$uninstallIdentity = "Software\Microsoft\Windows\CurrentVersion\Uninstall\$installerGuid"
foreach ($scope in 'User', 'Machine') {
    $previousInstallation = Get-StudioRegistryKey $scope $identity
    if ($null -ne $previousInstallation) {
        $previousInstallation.Dispose()
        throw "This installation smoke test requires a clean Windows profile or runner. Studio is already registered in $scope."
    }
}

$currentIdentity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($currentIdentity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run the Windows installation smoke test as an administrator to test both installation scopes.'
}

$before = @{ User = Get-StudioPathValue User; Machine = Get-StudioPathValue Machine }
$root = [IO.Directory]::CreateTempSubdirectory('tpv-studio-installer-smoke-').FullName
$shell = New-Object -ComObject Shell.Application
foreach ($scope in 'User', 'Machine') {
    $app = [IO.Path]::GetFullPath((Join-Path $root "Studio $scope"))
    if (-not $app.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Studio test destination is outside the temporary test directory.'
    }
    $flag = if ($scope -eq 'User') { '/currentuser' } else { '/allusers' }
    $other = if ($scope -eq 'User') { 'Machine' } else { 'User' }
    $cliDirectory = Join-Path $app 'cli'
    $uninstaller = Join-Path $app $uninstallerName
    $updateMarker = Join-Path $app 'resources/tpv-studio-install-kind'
    $desktop = if ($scope -eq 'Machine') { 'CommonDesktopDirectory' } else { 'DesktopDirectory' }
    $desktopFolder = [Environment]::GetFolderPath($desktop)
    $desktopShortcut = Join-Path $desktopFolder "$shortcutName.lnk"
    $expectedValue = if ([String]::IsNullOrEmpty($before[$scope].Value)) {
        $cliDirectory
    } else {
        $before[$scope].Value + ';' + $cliDirectory
    }
    $expectedKind = if ($null -ne $before[$scope].Kind) { $before[$scope].Kind } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }
    $expected = @{ Value = $expectedValue; Kind = $expectedKind }
    try {
        # NSIS requires /D to be the last argument and to be passed without quotes.
        $installArguments = "/S $flag /D=$app"
        Invoke-StudioInstaller $firstInstaller $installArguments
        Assert-StudioPath $scope $expected
        $firstShortcutName = Get-StudioRegisteredShortcutName $scope
        Assert-StudioStartShortcut $scope $app $firstShortcutName

        # Delete the test shortcut to make a remove-and-recreate upgrade observable.
        $firstDesktopShortcut = Join-Path $desktopFolder "$firstShortcutName.lnk"
        if (-not (Test-Path -LiteralPath $firstDesktopShortcut)) { throw 'The initial install did not create the test Desktop shortcut.' }
        Remove-Item -LiteralPath $firstDesktopShortcut
        Invoke-StudioInstaller $installer $installArguments
        if ((Test-Path -LiteralPath $desktopShortcut) -or (Test-Path -LiteralPath $firstDesktopShortcut)) {
            throw 'The upgrade recreated a deleted Desktop shortcut.'
        }
        if ($firstShortcutName -ne $shortcutName -and (Get-StudioStartMenu $scope).ParseName("$firstShortcutName.lnk")) {
            throw 'The upgrade left the old Start menu shortcut beside the renamed shortcut.'
        }
        Assert-StudioStartShortcut $scope $app $shortcutName
        Assert-StudioInstalledApp $scope
        Assert-StudioPath $scope $expected
        Assert-StudioPath $other $before[$other]
        if ((Get-Content -LiteralPath $updateMarker -Raw) -cne 'nsis') {
            throw 'The installed application is missing its NSIS update marker.'
        }

        $sessionPath = $env:Path
        try {
            # An existing shell still has its old environment after the installer runs.
            # Restrict the test PATH so the launcher must use its own bundled runtime.
            $env:Path = "$cliDirectory;$env:SystemRoot\System32"
            $downloader = Join-Path $app 'resources/media-tools/yt-dlp.exe'
            if (!(Test-Path -LiteralPath $downloader -PathType Leaf)) { throw 'The installer is missing bundled yt-dlp.' }
            $downloaderVersion = & $downloader --version
            if ($LASTEXITCODE -ne 0 -or $downloaderVersion -cne $expectedDownloader) { throw 'The installed yt-dlp did not return its pinned version.' }
            foreach ($name in 'karastudio-cli', 'tpv-karastudio', 'tpv-karaoke-studio') {
                $command = Get-Command $name -CommandType Application
                if ($command.Source -ne (Join-Path $cliDirectory "$name.exe")) {
                    throw "The installed $name command did not resolve inside the CLI folder."
                }
                $version = & $command.Source --version --json | ConvertFrom-Json
                if ($LASTEXITCODE -ne 0 -or $version.version -ne $package.version -or !$version.buildDate) {
                    throw "The installed $name command did not return version $($package.version)."
                }
                $usage = & $command.Source project info --help
                if ($LASTEXITCODE -ne 0 -or ($usage -join "`n") -cnotmatch '(?m)^  karastudio-cli project info\b') {
                    throw "The installed $name command did not show the expected project help."
                }
            }
        }
        finally { $env:Path = $sessionPath }
    }
    finally {
        if (Test-Path -LiteralPath $uninstaller) {
            Invoke-StudioInstaller $uninstaller "/S $flag"
        }
    }
    Assert-StudioPath $scope $before[$scope]
    Assert-StudioPath $other $before[$other]
    Write-Output "$scope Studio Installed apps entry, shortcut identity, CLI launch, bundled yt-dlp, upgrade, and PATH restoration passed."
}

[IO.Directory]::Delete($root, $false)
