using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace MdDocPrototype;
internal static class ExportPdf
{
    internal static async Task<byte[]> RenderAsync(Form owner, CoreWebView2Environment environment, string page)
    {
        // NavigateToString has a 2 MB UTF-8 ceiling. Fail clearly before creating a blank export.
        if (System.Text.Encoding.UTF8.GetByteCount(page) > 1_900_000)
            throw new IOException("PDF page exceeds the current 1.9 MB rendered-content limit.");
        using var form = new Form { ClientSize = new Size(1100, 900), FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Location = new Point(-30000, -30000) };
        using var view = new WebView2 { Dock = DockStyle.Fill };
        form.Controls.Add(view);
        form.Show(owner);
        await view.EnsureCoreWebView2Async(environment);
        var core = view.CoreWebView2;
        core.Settings.IsScriptEnabled = false;
        core.Settings.IsWebMessageEnabled = false;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += (_, e) => e.Response = environment.CreateWebResourceResponse(new MemoryStream(), 403, "Blocked", "");
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.PermissionRequested += (_, e) => e.State = CoreWebView2PermissionState.Deny;
        core.DownloadStarting += (_, e) => e.Cancel = true;
        core.FrameNavigationStarting += (_, e) => e.Cancel = true;
        var expectedUri = "data:text/html;charset=utf-8;base64," + Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(page)); var initial = true; ulong? navigationId = null; string failure = "";
        core.NavigationStarting += (_, e) => { if (!initial || e.Uri != expectedUri) e.Cancel = true; else { initial = false; navigationId = e.NavigationId; } };
        var ready = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        core.NavigationCompleted += (_, e) => { if(e.NavigationId==navigationId) { failure=e.WebErrorStatus.ToString(); ready.TrySetResult(e.IsSuccess); } };
        core.Navigate(expectedUri);
        if (!await ready.Task.WaitAsync(TimeSpan.FromSeconds(15))) throw new IOException("PDF export navigation failed: "+failure);
        var settings = environment.CreatePrintSettings();
        settings.ShouldPrintBackgrounds = true;
        settings.ShouldPrintHeaderAndFooter = false;
        using var pdf = await core.PrintToPdfStreamAsync(settings).WaitAsync(TimeSpan.FromSeconds(30));
        using var output = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await pdf.ReadAsync(buffer)) > 0)
        {
            if (output.Length + read > 64 * 1024 * 1024) throw new IOException("PDF output exceeds 64 MB.");
            output.Write(buffer, 0, read);
        }
        var bytes = output.ToArray();
        if (!bytes.AsSpan().StartsWith("%PDF-"u8)) throw new IOException("PDF output is invalid.");
        return bytes;
    }
}
