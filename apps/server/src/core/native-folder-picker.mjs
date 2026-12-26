import { execFile as execFileCallback } from 'node:child_process'
import { promisify } from 'node:util'

const execFile = promisify(execFileCallback)

/**
 * Opens the operating system's folder browser from the local RAG server.
 * Browsers deliberately hide absolute filesystem paths, while indexing needs
 * one; keeping this operation on the localhost-only server bridges that gap.
 */
export async function pickNativeFolder() {
  if (process.platform !== 'win32') {
    throw new Error('Native folder selection is currently available on Windows. Enter the project path manually instead.')
  }

  // FolderBrowserDialog is the legacy tree-only picker. The Windows Common Item
  // Dialog with FOS_PICKFOLDERS uses the modern File Explorer experience instead.
  const script = `
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

[Flags]
internal enum FileDialogOptions : uint
{
    PickFolders = 0x00000020,
    ForceFileSystem = 0x00000040,
    PathMustExist = 0x00000800
}

internal enum ShellDisplayName : uint
{
    FileSystemPath = 0x80058000
}

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IShellItem
{
    void BindToHandler(IntPtr bindContext, ref Guid handlerId, ref Guid interfaceId, out IntPtr result);
    void GetParent(out IShellItem parent);
    [PreserveSig]
    int GetDisplayName(ShellDisplayName displayName, out IntPtr path);
    void GetAttributes(uint mask, out uint attributes);
    void Compare(IShellItem other, uint hint, out int order);
}

[ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IFileDialog
{
    [PreserveSig]
    int Show(IntPtr parent);
    void SetFileTypes(uint count, IntPtr filters);
    void SetFileTypeIndex(uint index);
    void GetFileTypeIndex(out uint index);
    void Advise(IntPtr events, out uint cookie);
    void Unadvise(uint cookie);
    void SetOptions(FileDialogOptions options);
    void GetOptions(out FileDialogOptions options);
    void SetDefaultFolder(IShellItem folder);
    void SetFolder(IShellItem folder);
    void GetFolder(out IShellItem folder);
    void GetCurrentSelection(out IShellItem item);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string name);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string name);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string text);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string label);
    void GetResult(out IShellItem item);
    void AddPlace(IShellItem item, int placement);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string extension);
    void Close(int result);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr filter);
}

[ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
internal interface IFileOpenDialog : IFileDialog
{
    void GetResults(out IntPtr items);
    void GetSelectedItems(out IntPtr items);
}

[ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
internal class FileOpenDialog
{
}

public static class SageWeaveFolderPicker
{
    public static string Pick(string title)
    {
        IFileOpenDialog dialog = null;
        try
        {
            dialog = (IFileOpenDialog)new FileOpenDialog();
            dialog.SetOptions(
                FileDialogOptions.PickFolders |
                FileDialogOptions.ForceFileSystem |
                FileDialogOptions.PathMustExist);
            dialog.SetTitle(title);

            // HRESULT 0x800704C7 is returned when the user cancels.
            if (dialog.Show(IntPtr.Zero) != 0)
            {
                return null;
            }

            IShellItem selected;
            dialog.GetResult(out selected);

            IntPtr rawPath;
            if (selected.GetDisplayName(ShellDisplayName.FileSystemPath, out rawPath) != 0 || rawPath == IntPtr.Zero)
            {
                return null;
            }

            try
            {
                return Marshal.PtrToStringUni(rawPath);
            }
            finally
            {
                Marshal.FreeCoTaskMem(rawPath);
            }
        }
        finally
        {
            if (dialog != null && Marshal.IsComObject(dialog))
            {
                Marshal.FinalReleaseComObject(dialog);
            }
        }
    }
}
'@

$selectedPath = [SageWeaveFolderPicker]::Pick('Select a project folder to analyze in SageWeave')
if ($selectedPath) { [Console]::Out.Write($selectedPath) }
`

  try {
    const { stdout } = await execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { encoding: 'utf8', timeout: 120_000, windowsHide: true, maxBuffer: 1024 * 1024 },
    )
    const selectedPath = stdout.trim()
    return selectedPath || null
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error'
    throw new Error(`Could not open the Windows folder picker: ${message}`)
  }
}
