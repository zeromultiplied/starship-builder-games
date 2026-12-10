# 纯逻辑单测：先编译，再用 Node 自带测试跑一遍
#
# 用法：powershell -File tools/test-rules.ps1
#
# 编译产物与临时声明只落在系统临时目录，跑完即删，不污染工程；
# 单测文件放在 tools/ 下（不在 assets/ 里），不会被打进游戏包。
# 工程里没有 node_modules，也就没有 @types/node：这里在临时目录补一份最小声明
# （node:test / node:assert），只为让 tsc 通过类型检查，运行时仍用 Node 自带的实现。
# 任一步失败都以非 0 退出码结束。

$ErrorActionPreference = 'Stop'
$projectPath = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$workDir = Join-Path ([System.IO.Path]::GetTempPath()) ('starship-rules-' + [Guid]::NewGuid().ToString('N'))
$outDir = Join-Path $workDir 'out'
$typesRoot = Join-Path $workDir 'node_modules\@types'
$typesDir = Join-Path $typesRoot 'node'

$rulesSource = Join-Path $projectPath 'assets\game\scripts\core\rules.ts'
$testSource = Join-Path $projectPath 'tools\rules.test.ts'

$shim = @'
declare module 'node:test' {
    export function test(name: string, fn: () => void | Promise<void>): void;
}
declare module 'node:assert' {
    export function equal(actual: unknown, expected: unknown, message?: string): void;
    export function deepStrictEqual(actual: unknown, expected: unknown, message?: string): void;
    export function notDeepStrictEqual(actual: unknown, expected: unknown, message?: string): void;
    export function ok(value: unknown, message?: string): void;
}
'@

New-Item -ItemType Directory -Force -Path $typesDir | Out-Null
Set-Content -Path (Join-Path $typesDir 'index.d.ts') -Value $shim -Encoding UTF8

$tscArgs = @(
    $rulesSource,
    $testSource,
    '--outDir', $outDir,
    '--rootDir', $projectPath,
    '--module', 'commonjs',
    '--target', 'ES2020',
    '--strict',
    '--skipLibCheck',
    '--typeRoots', $typesRoot,
    '--types', 'node'
)

$testExit = 1
try {
    Write-Host "工程：$projectPath"
    Write-Host "编译：core/rules.ts + tools/rules.test.ts -> $outDir"
    & npx -y -p typescript@5.6.3 tsc @tscArgs
    if ($LASTEXITCODE -ne 0) {
        throw "编译失败，退出码 $LASTEXITCODE"
    }

    $testFile = Join-Path $outDir 'tools\rules.test.js'
    if (-not (Test-Path $testFile)) {
        throw "编译产物缺失：$testFile"
    }

    Write-Host "运行单测：node --test tools/rules.test.js"
    & node --test $testFile
    $testExit = $LASTEXITCODE
} finally {
    Remove-Item -Recurse -Force $workDir -ErrorAction SilentlyContinue
}

if ($testExit -ne 0) {
    Write-Host "单测失败，退出码 $testExit"
    exit 1
}

Write-Host "单测全部通过。"
exit 0
