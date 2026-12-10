# 微信小游戏命令行出包
#
# 用法：
#   powershell -File tools/build-wechat.ps1              # 正式包
#   powershell -File tools/build-wechat.ps1 -Debug       # 调试包
#   powershell -File tools/build-wechat.ps1 -EditorPath "D:\...\CocosCreator.exe"
#
# 出包后打印主包与每个分包的实际体积，并对照微信 4MB 主包上限给出结论。
# 注意：Cocos 的命令行构建必须在编辑器未打开本工程时执行，否则会抢文件锁。

param(
    [string]$EditorPath = "",
    [switch]$DebugMode
)

$ErrorActionPreference = 'Stop'
$projectPath = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$buildDir = Join-Path $projectPath 'build\wechatgame'
$mainLimitBytes = 4MB

function Find-Editor {
    if ($EditorPath -ne "") {
        if (Test-Path $EditorPath) { return $EditorPath }
        throw "指定的编辑器路径不存在：$EditorPath"
    }
    # 常见安装位置：Creator 的 ProgramData 可能被装到非系统盘，逐个探测
    $candidates = @(
        (Join-Path $env:ProgramData 'cocos\editors\Creator\3.8.8\CocosCreator.exe'),
        'C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe',
        'D:\Users\AppData\All Users\cocos\editors\Creator\3.8.8\CocosCreator.exe'
    )
    foreach ($path in $candidates) {
        if (Test-Path $path) { return $path }
    }
    throw "未找到 CocosCreator.exe，请用 -EditorPath 显式指定"
}

function Get-DirSize($path) {
    if (-not (Test-Path $path)) { return 0 }
    $sum = (Get-ChildItem $path -Recurse -File | Measure-Object -Property Length -Sum).Sum
    if ($null -eq $sum) { return 0 }
    return [int64]$sum
}

function Format-Size($bytes) {
    if ($bytes -ge 1MB) { return ('{0:N2} MB' -f ($bytes / 1MB)) }
    return ('{0:N0} KB' -f ($bytes / 1KB))
}

$editor = Find-Editor
Write-Host "编辑器：$editor"
Write-Host "工程：  $projectPath"

$debugFlag = 'false'
if ($DebugMode) { $debugFlag = 'true' }

$buildArgs = "platform=wechatgame;debug=$debugFlag;md5Cache=false"
Write-Host "构建参数：$buildArgs"
Write-Host "开始构建（首次构建较慢，请勿关闭窗口）..."

& $editor --project $projectPath --build $buildArgs
$exitCode = $LASTEXITCODE
if ($exitCode -ne 0) {
    throw "构建失败，退出码 $exitCode"
}

if (-not (Test-Path $buildDir)) {
    throw "构建命令返回成功，但没有找到输出目录：$buildDir"
}

# 以 game.json 的分包声明为准拆分体积，避免把分包算进主包
$totalBytes = Get-DirSize $buildDir
$subpackages = @()
$gameJsonPath = Join-Path $buildDir 'game.json'
if (Test-Path $gameJsonPath) {
    $gameJson = Get-Content $gameJsonPath -Raw | ConvertFrom-Json
    $declared = $gameJson.subpackages
    if ($null -eq $declared) { $declared = $gameJson.subPackages }
    if ($null -ne $declared) {
        foreach ($item in $declared) {
            $root = $item.root
            if ($null -eq $root -or $root -eq "") { $root = $item.name }
            $subpackages += @{ Name = $item.name; Bytes = (Get-DirSize (Join-Path $buildDir $root)) }
        }
    }
} else {
    Write-Warning "未找到 game.json，无法拆分主包与分包，只报总体积"
}

$subTotal = 0
foreach ($pkg in $subpackages) { $subTotal += $pkg.Bytes }
$mainBytes = $totalBytes - $subTotal

Write-Host ""
Write-Host "==== 包体报告 ===="
Write-Host ("主包            {0}" -f (Format-Size $mainBytes))
foreach ($pkg in $subpackages) {
    Write-Host ("分包 {0,-12} {1}" -f $pkg.Name, (Format-Size $pkg.Bytes))
}
Write-Host ("合计            {0}" -f (Format-Size $totalBytes))
Write-Host ""

if ($mainBytes -gt $mainLimitBytes) {
    Write-Warning ("主包超限：{0} > 4 MB，微信无法上传。把大资源移到 Bundle 并设为分包/远程包。" -f (Format-Size $mainBytes))
    exit 1
}

Write-Host "主包在 4 MB 限制内。"
exit 0
