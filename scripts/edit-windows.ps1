# Exercises a disposable classic Win32 edit on the CI desktop, never a user's window.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Hosted Windows runner only' }
$helper = (Resolve-Path "$PSScriptRoot/../dist/win-unpacked/resources/native/system-text.exe").Path
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;

public static class FieldTest {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr CreateWindowExW(int ex, string kind, string text, int style,
        int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr args);
    [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetFocus();
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern IntPtr SendMessageW(IntPtr h,int msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern bool SetWindowTextW(IntPtr h,string s);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h,StringBuilder s,int n);
    public static string Read(IntPtr h) {
        var b = new StringBuilder(256);
        GetWindowTextW(h, b, b.Capacity);
        return b.ToString();
    }
}
'@
function Wait-FieldEvent($Task) {
    $timer = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not $Task.IsCompleted) {
        [System.Windows.Forms.Application]::DoEvents()
        if ($timer.ElapsedMilliseconds -gt 6500) { throw 'Timed out waiting for edit pipe' }
        Start-Sleep -Milliseconds 4
    }
    return $Task.GetAwaiter().GetResult()
}
function Send-FieldValue([string]$Value, [string]$Expected) {
    $pending = $process.StandardOutput.ReadLineAsync()
    if (-not $process.HasExited) {
        $part = if ($Value -ceq 'undo') { $Value } else { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($Value)) }
        try { $process.StandardInput.WriteLine($part) }
        catch [System.IO.IOException] { if ($Expected) { throw } }
    }
    $line = Wait-FieldEvent $pending
    if ([string]$line -cne $Expected) { throw "$scenario expected '$Expected', received '$line'" }
}
foreach ($scenario in 'apply','stale','moved','undo-stale','read-only','password','wrong-text') {
    $hostForm = [System.Windows.Forms.Form]::new()
    $process = [System.Diagnostics.Process]::new()
    try {
        $hostForm.Text = 'LingoSpan editor fixture'
        $hostForm.Show()
        $style = 0x50010080
        if ($scenario -eq 'read-only') { $style = $style -bor 0x800 }
        if ($scenario -eq 'password') { $style = $style -bor 0x20 }
        $before = 'A / 本日提出 2 件 / Z'
        $original = '本日提出 2 件'
        $replacement = '本日 2 件を提出します。'
        $after = $before.Replace($original, $replacement)
        $h = [FieldTest]::CreateWindowExW(0,'EDIT',$before,$style,5,10,265,40,$hostForm.Handle,0,0,0)
        if ($h -eq 0) { throw 'CreateWindowExW failed' }
        $hostForm.Activate()
        [void][FieldTest]::SetForegroundWindow($hostForm.Handle)
        [System.Windows.Forms.Application]::DoEvents()
        [void][FieldTest]::SetFocus($h)
        [void][FieldTest]::SendMessageW($h, 0xb1, 4, (4 + $original.Length))
        if ([FieldTest]::GetFocus() -ne $h -or [FieldTest]::GetForegroundWindow() -ne $hostForm.Handle) {
            throw 'The fixture is not in focus'
        }
        $process.StartInfo.FileName = $helper
        # The field owner must differ from the caller ID, as with a real external editor.
        $process.StartInfo.Arguments = "--edit-selection $((Get-Process -Id $PID).Parent.Id)"
        $process.StartInfo.UseShellExecute = $false
        $process.StartInfo.CreateNoWindow = $true
        $process.StartInfo.RedirectStandardInput = $true
        $process.StartInfo.RedirectStandardOutput = $true
        [void]$process.Start()
        $want = $before
        if ($scenario -in 'password','read-only','wrong-text') {
            $sent = if ($scenario -eq 'wrong-text') { 'another selection' } else { $original }
            Send-FieldValue $sent ''
        } else {
            Send-FieldValue $original 'ready'
            if ($scenario -eq 'stale') {
                $want += '!'
                [void][FieldTest]::SetWindowTextW($h,$want)
                [void][FieldTest]::SendMessageW($h,0xb1,4,(4+$original.Length))
            }
            if ($scenario -eq 'moved') { [void][FieldTest]::SendMessageW($h,0xb1,0,2) }
            if ($scenario -in 'stale','moved') {
                Send-FieldValue $replacement ''
            } else {
                Send-FieldValue $replacement 'applied'
                if ([FieldTest]::Read($h) -cne $after) { throw 'Replacement spilled outside the selected range' }
                if ($scenario -eq 'apply') { Send-FieldValue 'undo' 'restored' }
                else {
                    $want = $after + '!'
                    [void][FieldTest]::SetWindowTextW($h,$want)
                    Send-FieldValue 'undo' ''
                }
            }
        }
        if ([FieldTest]::Read($h) -cne $want) { throw "$scenario did not preserve the field" }
        if (-not $process.WaitForExit(2000)) { throw 'Helper did not exit' }
        $expectedExit = if ($scenario -eq 'apply') { 0 } else { 6 }
        if ($process.ExitCode -ne $expectedExit) { throw "$scenario exit code $($process.ExitCode)" }
        Write-Host "Verified $scenario"
    } finally {
        if ($process.StartInfo.FileName -and -not $process.HasExited) { $process.Kill() }
        $process.Dispose()
        $hostForm.Dispose()
    }
}
