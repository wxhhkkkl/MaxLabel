export const rawScript = String.raw`
function Initialize-Raw {
  if ('MaxLabelRawPrint' -as [type]) { return }
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class MaxLabelRawPrint {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  struct PRINTER_INFO_5 { public string name, port; public uint attributes, timeout, retry; }
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)]
  static extern bool EnumPrinters(uint flags, string name, uint level, IntPtr buf, uint size, out uint needed, out uint count);
  public static string QueueForPort(string port) {
    uint size, count;
    if (EnumPrinters(2, null, 5, IntPtr.Zero, 0, out size, out count)) return null;
    if (Marshal.GetLastWin32Error() != 122) throw new System.ComponentModel.Win32Exception();
    IntPtr buf = Marshal.AllocHGlobal(checked((int)size));
    try {
      if (!EnumPrinters(2, null, 5, buf, size, out size, out count)) throw new System.ComponentModel.Win32Exception();
      for (int i = 0; i < count; i++) {
        var ptr = IntPtr.Add(buf, i * Marshal.SizeOf(typeof(PRINTER_INFO_5)));
        var printer = (PRINTER_INFO_5)Marshal.PtrToStructure(ptr, typeof(PRINTER_INFO_5));
        if (String.Equals(port, printer.port, StringComparison.OrdinalIgnoreCase)) return printer.name;
      }
      return null;
    } finally { Marshal.FreeHGlobal(buf); }
  }
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)] public class DOCINFO { [MarshalAs(UnmanagedType.LPWStr)] public string pDocName; [MarshalAs(UnmanagedType.LPWStr)] public string pOutputFile; [MarshalAs(UnmanagedType.LPWStr)] public string pDataType; }
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern bool OpenPrinter(string name, out IntPtr h, IntPtr def);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool ClosePrinter(IntPtr h);
  [DllImport("winspool.drv", CharSet=CharSet.Unicode, SetLastError=true)] public static extern int StartDocPrinter(IntPtr h, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndDocPrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool StartPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool EndPagePrinter(IntPtr h);
  [DllImport("winspool.drv", SetLastError=true)] public static extern bool WritePrinter(IntPtr h, byte[] buf, int count, out int written);
}
'@
}

function Send-Raw($portName, $file) {
  Initialize-Raw
  $queueName = [MaxLabelRawPrint]::QueueForPort($portName)
  if (!$queueName) { return 'NOQUEUE:' + $portName }
  $bytes = [System.IO.File]::ReadAllBytes($file)
  $h = [IntPtr]::Zero
  if (![MaxLabelRawPrint]::OpenPrinter($queueName, [ref]$h, [IntPtr]::Zero)) { return 'OPENFAIL:' + $queueName }
  try {
    $di = New-Object MaxLabelRawPrint+DOCINFO
    $di.pDocName = 'MaxLabel'
    $di.pDataType = 'RAW'
    if ([MaxLabelRawPrint]::StartDocPrinter($h, 1, $di) -eq 0) { throw 'StartDocPrinter failed' }
    try {
      if (![MaxLabelRawPrint]::StartPagePrinter($h)) { throw 'StartPagePrinter failed' }
      $written = 0
      try {
        $ok = [MaxLabelRawPrint]::WritePrinter($h, $bytes, $bytes.Length, [ref]$written)
      } finally { $endPageOk = [MaxLabelRawPrint]::EndPagePrinter($h) }
    } finally { $endDocOk = [MaxLabelRawPrint]::EndDocPrinter($h) }
  } finally { [void][MaxLabelRawPrint]::ClosePrinter($h) }
  if (-not $ok -or -not $endPageOk -or -not $endDocOk -or $written -ne $bytes.Length) {
    return 'INCOMPLETE:' + $queueName + ':' + $written
  }
  return 'OK:' + $queueName + ':' + $written
}
`
