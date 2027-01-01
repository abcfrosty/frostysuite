# hidden.ps1 <script> <log>: runs a script on a Windows desktop nobody sees, and ends everything it left there
param([string]$script,[string]$log,[int]$seconds=80)
Add-Type @'
using System;using System.Runtime.InteropServices;
public class H{
[DllImport("user32.dll",CharSet=CharSet.Unicode,SetLastError=true)]public static extern IntPtr CreateDesktopW(string n,IntPtr a,IntPtr b,uint f,uint access,IntPtr s);
[DllImport("user32.dll")]public static extern bool CloseDesktop(IntPtr h);
[StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]public struct SI{public int cb;public string r,desk,title;public int x,y,xs,ys,xc,yc,fa,fl;public short sw,r2;public IntPtr r3,i,o,e;}
[StructLayout(LayoutKind.Sequential)]public struct PI{public IntPtr p,t;public int pid,tid;}
[DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)]public static extern bool CreateProcessW(string a,System.Text.StringBuilder c,IntPtr p,IntPtr t,bool i,uint f,IntPtr e,string d,ref SI s,out PI o);
[DllImport("kernel32.dll")]public static extern uint WaitForSingleObject(IntPtr h,uint ms);
[DllImport("kernel32.dll",CharSet=CharSet.Unicode)]static extern IntPtr CreateJobObjectW(IntPtr a,string n);
[DllImport("kernel32.dll")]static extern bool SetInformationJobObject(IntPtr j,int k,byte[] v,int n);
[DllImport("kernel32.dll")]static extern bool AssignProcessToJobObject(IntPtr j,IntPtr p);
[DllImport("kernel32.dll")]static extern uint ResumeThread(IntPtr t);
[DllImport("kernel32.dll")]public static extern bool TerminateJobObject(IntPtr j,uint c);
// Everything it starts belongs to one job (KILL_ON_JOB_CLOSE), so nothing outlives the test.
public static IntPtr Hold(PI o){IntPtr j=CreateJobObjectW(IntPtr.Zero,null);byte[] v=new byte[IntPtr.Size==8?144:112];v[17]=0x20;if(!SetInformationJobObject(j,9,v,v.Length)||!AssignProcessToJobObject(j,o.p))return IntPtr.Zero;ResumeThread(o.t);return j;}
}
'@
Remove-Item $log -EA 0; if(Test-Path $log){"another run still writes to $log";exit 1}
$name="frosty-hidden-$PID"; $d=[H]::CreateDesktopW($name,[IntPtr]::Zero,[IntPtr]::Zero,0,0x10000000,[IntPtr]::Zero)
if($d -eq [IntPtr]::Zero){"no desktop";exit 1}
$s=New-Object H+SI; $s.cb=[Runtime.InteropServices.Marshal]::SizeOf($s); $s.desk="winsta0\$name"; $o=New-Object H+PI
$c=New-Object Text.StringBuilder "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$script`" -log `"$log`""
if(-not [H]::CreateProcessW([NullString]::Value,$c,[IntPtr]::Zero,[IntPtr]::Zero,$false,0x08000004,[IntPtr]::Zero,[NullString]::Value,[ref]$s,[ref]$o)){"start failed";exit 1}
$j=[H]::Hold($o); if($j -eq [IntPtr]::Zero){"no job"; Stop-Process -Id $o.pid -Force; exit 1}
$w=[H]::WaitForSingleObject($o.p,$seconds*1000); if($w -ne 0){"TOO LONG"}
[void][H]::TerminateJobObject($j,1)
[void][H]::CloseDesktop($d); Get-Content $log
