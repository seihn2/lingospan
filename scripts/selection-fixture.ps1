# Input is restricted to this fixture on a fresh GitHub-hosted Windows runner.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Requires an isolated hosted runner.'
}
Add-Type -AssemblyName PresentationFramework
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class DragFixture {
  [StructLayout(LayoutKind.Sequential)]
  public struct Point { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point pt);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint kind, uint x, uint y, uint data, UIntPtr extra);
  public static void MoveWithin(IntPtr hwnd, int x, int y) {
    if (GetForegroundWindow()!=hwnd || WindowFromPoint(new Point{X=x,Y=y})!=hwnd)
      throw new InvalidOperationException("The sample is not foreground at the requested point.");
    if (!SetCursorPos(x,y)) throw new InvalidOperationException("No interactive desktop.");
  }
}
"@
function Update-SampleWindow([int] $ticks) {
    for ($i=0; $i -lt $ticks; $i++) {
        [System.Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 25
    }
}
$window = New-Object System.Windows.Window
$window.Title = 'LingoSpan selection fixture'
$window.WindowStartupLocation = 'CenterScreen'
$window.WindowStyle = 'None'
$window.Width = 500
$window.Height = 140
$window.Topmost = $true
$box = New-Object System.Windows.Controls.TextBox
$box.Text = 'LingoSpan test selection'
$box.FontSize = 22
$box.Padding = 20
$box.VerticalContentAlignment = 'Center'
$window.Content = $box
try {
    $window.Show()
    [void]$window.Activate()
    [void]$box.Focus()
    Update-SampleWindow 24
    $hwnd = [System.Windows.Interop.WindowInteropHelper]::new($window).Handle
    $first = $box.GetRectFromCharacterIndex(0)
    $last = $box.GetRectFromCharacterIndex($box.Text.Length - 1, $true)
    $y = $first.Y + $first.Height/2
    $start = $box.PointToScreen([System.Windows.Point]::new($first.X-1, $y))
    $end = $box.PointToScreen([System.Windows.Point]::new($last.Right+10, $y))
    [DragFixture]::MoveWithin($hwnd,$start.X,$start.Y)
    Update-SampleWindow 4
    [DragFixture]::MoveWithin($hwnd,$start.X,$start.Y)
    [DragFixture]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
    try {
        for ($step=1; $step -le 14; $step++) {
            Update-SampleWindow 1
            [DragFixture]::MoveWithin($hwnd, ($start.X + ($end.X-$start.X)*$step/14), $start.Y)
        }
        Update-SampleWindow 2
    } finally {
        [DragFixture]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
    }
    Update-SampleWindow 3
    if ($box.SelectedText -cne $box.Text) { throw 'The drag did not select the exact sample.' }
    [Console]::WriteLine('DRAG_OK')
    Update-SampleWindow 1300
} finally {
    $window.Close()
}
