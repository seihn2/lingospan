# Input is restricted to this fixture on a fresh GitHub-hosted Windows runner.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Requires an isolated hosted runner.'
}
Add-Type -AssemblyName PresentationFramework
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
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point pt);
  public static void MoveWithin(IntPtr hwnd, int x, int y) {
    if (GetForegroundWindow()!=hwnd || WindowFromPoint(new Point{X=x,Y=y})!=hwnd)
      throw new InvalidOperationException("The sample is not foreground at the requested point.");
    Point pos;
    if (!SetCursorPos(x,y) || !GetCursorPos(out pos) || Math.Abs(pos.X-x)>2 || Math.Abs(pos.Y-y)>2)
      throw new InvalidOperationException("No interactive pointer at sample.");
  }
}
"@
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
$timer = [System.Windows.Threading.DispatcherTimer]::new()
$timer.Interval = [TimeSpan]::FromMilliseconds(55)
$script:ticks = 0
$script:held = $false
$script:passed = $false
$box.Add_PreviewMouseDown({ [Console]::WriteLine('WPF pointer down') })
$box.Add_PreviewMouseUp({ [Console]::WriteLine('WPF pointer up') })
$timer.Add_Tick({
    $script:ticks++
    try {
        if ($script:ticks -eq 2) {
            [void]$window.Activate()
            [void]$box.Focus()
        }
        if ($script:ticks -eq 10) {
            $script:hwnd = [System.Windows.Interop.WindowInteropHelper]::new($window).Handle
            $first = $box.GetRectFromCharacterIndex(0)
            $y = $box.ActualHeight / 2
            $script:start = $box.PointToScreen([System.Windows.Point]::new($first.X+1, $y))
            $script:end = $box.PointToScreen([System.Windows.Point]::new($box.ActualWidth-36, $y))
            [Console]::WriteLine("Test points $start to $end / focused $($box.IsKeyboardFocused)")
            [DragFixture]::MoveWithin($hwnd,$start.X,$start.Y)
        } elseif ($script:ticks -eq 13) {
            [DragFixture]::MoveWithin($hwnd,$start.X,$start.Y)
            [DragFixture]::mouse_event(2,0,0,0,[UIntPtr]::Zero)
            $script:held = $true
        } elseif ($script:ticks -ge 14 -and $script:ticks -le 24) {
            $step = $script:ticks-13
            [DragFixture]::MoveWithin($hwnd, ($start.X + ($end.X-$start.X)*$step/11), $start.Y)
        } elseif ($script:ticks -eq 26) {
            [DragFixture]::mouse_event(4,0,0,0,[UIntPtr]::Zero)
            $script:held = $false
        } elseif ($script:ticks -eq 30) {
            [Console]::WriteLine("Selection start $($box.SelectionStart), length $($box.SelectionLength)")
            if ($box.SelectedText -cne $box.Text) { throw 'The drag did not select the exact sample.' }
            $script:passed = $true
            [Console]::WriteLine('DRAG_OK')
        } elseif ($script:ticks -ge 500) {
            $window.Close()
        }
    } catch {
        [Console]::Error.WriteLine($_.Exception.Message)
        $window.Close()
    }
})
try {
    $timer.Start()
    [void]$window.ShowDialog()
} finally {
    $timer.Stop()
    if ($script:held) { [DragFixture]::mouse_event(4,0,0,0,[UIntPtr]::Zero) }
}
if (!$script:passed) { exit 1 }
