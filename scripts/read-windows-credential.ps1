param(
  [Parameter(Mandatory = $true)]
  [string]$Target
)

$signature = @'
using System;
using System.Runtime.InteropServices;
public static class NativeCredential {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CREDENTIAL {
    public UInt32 Flags;
    public UInt32 Type;
    public IntPtr TargetName;
    public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public UInt32 CredentialBlobSize;
    public IntPtr CredentialBlob;
    public UInt32 Persist;
    public UInt32 AttributeCount;
    public IntPtr Attributes;
    public IntPtr TargetAlias;
    public IntPtr UserName;
  }
  [DllImport("Advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential);
  [DllImport("Advapi32.dll", SetLastError = true)]
  public static extern void CredFree(IntPtr credential);
}
'@
Add-Type -TypeDefinition $signature
$ptr = [IntPtr]::Zero
if (-not [NativeCredential]::CredRead($Target, 1, 0, [ref]$ptr)) {
  throw "Credential not found"
}
try {
  $credential = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][NativeCredential+CREDENTIAL])
  $bytes = New-Object byte[] $credential.CredentialBlobSize
  if ($credential.CredentialBlobSize -gt 0) {
    [Runtime.InteropServices.Marshal]::Copy($credential.CredentialBlob, $bytes, 0, $credential.CredentialBlobSize)
  }
  $secret = [Text.Encoding]::Unicode.GetString($bytes).TrimEnd([char]0)
  [PSCustomObject]@{
    target = $Target
    userName = [Runtime.InteropServices.Marshal]::PtrToStringUni($credential.UserName)
    secret = $secret
  } | ConvertTo-Json -Compress
} finally {
  if ($ptr -ne [IntPtr]::Zero) { [NativeCredential]::CredFree($ptr) }
}
