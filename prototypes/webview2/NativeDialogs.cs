namespace MdDocPrototype;

internal static class NativeDialogs
{
    internal static DialogResult Show(IWin32Window owner, FileDialog dialog, string data)
    {
        #if DEBUG || MDDOC_PROFILE
        if (Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST") == "1")
        {
            var purpose = dialog is OpenFileDialog ? "OPEN" : dialog.DefaultExt == "md" ? "SAVE" : "EXPORT";
            var suggested = Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST_" + purpose + "_PATH");
            if (!string.IsNullOrEmpty(suggested))
            {
                if (!Path.IsPathFullyQualified(suggested) || suggested.StartsWith(@"\\") || new DriveInfo(Path.GetPathRoot(suggested)!).DriveType != DriveType.Fixed)
                    throw new IOException("Diagnostic suggested paths must be on a local fixed drive.");
                dialog.InitialDirectory = Path.GetDirectoryName(suggested);
                                dialog.FileName = Path.GetFullPath(suggested);
#if DEBUG
                if (Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST_AUTO_CONFIRM") == "1")
                {
                    var testRoot = Path.GetFullPath(data).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                    if (!dialog.FileName.StartsWith(testRoot, StringComparison.OrdinalIgnoreCase))
                        throw new IOException("Automatic diagnostic targets must stay inside isolated test data.");
                    Trace(data, "dialog.synthetic-target; native confirmation NOT exercised");
                    return DialogResult.OK;
                }
#endif
            }
        }
#endif
        Trace(data, $"dialog.before type={dialog.GetType().Name} apartment={Thread.CurrentThread.GetApartmentState()} thread={Environment.CurrentManagedThreadId}");
        try
        {
            var result = dialog.ShowDialog(owner);
            Trace(data, $"dialog.after result={result}");
            return result;
        }
        catch (Exception error)
        {
            Trace(data, $"dialog.error type={error.GetType().Name}");
            throw;
        }
    }

    internal static bool ConfirmExport(IWin32Window owner, IReadOnlyList<string> warnings, string data)
    {
        if (warnings.Count == 0) return true;
#if DEBUG
        if (Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST") == "1" && Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST_AUTO_CONFIRM") == "1")
        {
            Trace(data, "export.synthetic-warning-accept; native confirmation NOT exercised");
            return true;
        }
#endif
        return MessageBox.Show(owner, "原型导出注意事项：\n\n" + string.Join("\n\n", warnings.Select(UserMessages.Text)) + "\n\n是否继续？", "MdDoc 原型导出", MessageBoxButtons.OKCancel, MessageBoxIcon.Warning) == DialogResult.OK;
    }

    internal static void Trace(string data, string message)
    {
#if DEBUG || MDDOC_PROFILE
        if (Environment.GetEnvironmentVariable("MDDOC_WEBVIEW_TEST") == "1")
            File.AppendAllText(Path.Combine(data, "native-diagnostics.log"), $"{DateTime.UtcNow:O} {message}\n");
#endif
    }
}

#if DEBUG || MDDOC_PROFILE
internal sealed class DialogProbe : Form
{
    internal DialogProbe()
    {
        Text = "MdDoc 原生文件对话框诊断";
        Width = 720;
        Height = 240;
        var data = Environment.GetEnvironmentVariable("MDDOC_TEST_DATA")
            ?? throw new InvalidOperationException("An isolated MDDOC_TEST_DATA is required for the dialog probe.");
        Directory.CreateDirectory(data);
        var label = new Label { Text = "此诊断不加载 WebView2。请选择合成测试文件，或取消。", Dock = DockStyle.Top, Height = 50 };
        Controls.Add(label);
        var panel = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 100 };
        Controls.Add(panel);
        foreach (var modern in new[] { true, false })
        {
            var button = new Button { Text = modern ? "现代打开对话框" : "经典打开对话框", Width = 160, Height = 45 };
            button.Click += (_, _) =>
            {
                using var dialog = new OpenFileDialog { AutoUpgradeEnabled = modern, InitialDirectory = data, Filter = "Markdown|*.md", CheckFileExists = true };
                label.Text = "正在打开：" + button.Text;
                label.Refresh();
                label.Text = "返回结果：" + NativeDialogs.Show(this, dialog, data);
            };
            panel.Controls.Add(button);
        }
    }
}
#endif
