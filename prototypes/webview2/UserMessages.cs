using System.Diagnostics;
using System.Text;
namespace MdDocPrototype;

// Translate only at the UI boundary. Internal exception contracts and validators stay intact.
internal static class UserMessages
{
    static readonly Dictionary<string, string> Known = new(StringComparer.Ordinal)
    {
        ["Only local fixed-drive paths are supported; UNC, device and mapped network paths are blocked."] = "只支持本地固定磁盘路径，不支持 UNC、设备路径或映射的网络磁盘。",
        ["Symbolic links/reparse points are not supported."] = "不支持符号链接或重解析点，请选择本地普通文件。",
        ["Choose an absolute Markdown file path."] = "请选择使用完整路径的 Markdown 文件。",
        ["Opening this document exceeds the 24 MB UTF-8 session limit."] = "打开此文档将超过 24 MiB 的 UTF-8 会话容量限制，请先关闭部分文档。",
        ["Maximum 20 tabs."] = "最多可同时打开 20 个标签。",
        ["Session size limit reached."] = "已达到 24 MiB 会话容量限制，请减少打开文档的总大小。",
        ["Document exceeds 12 MB UTF-8."] = "文档超过 12 MiB 的 UTF-8 容量限制。",
        ["No save path was selected."] = "尚未选择保存位置。",
        ["This save target is already open in another tab. Choose a different file."] = "目标文件已在另一个标签中打开，请选择其他文件。",
        ["External modification conflict. Original file was not overwritten. Use Save As."] = "文件已被外部程序修改或移除，未覆盖原文件。请使用“另存为”。",
        ["Document exceeds the 12 MiB file limit."] = "文档超过 12 MiB 文件大小限制，无法打开。",
        ["Document changed while being read. Nothing was opened."] = "读取期间文件发生变化，未打开文件。请确认文件不再被其他程序修改后重试。",
        ["Document contains invalid UTF-16. Nothing was saved."] = "文档包含不完整的 Unicode 字符，未保存任何内容。请检查并修正文本。",
        ["Encoded document exceeds the 12 MiB file limit including line endings and UTF-8 BOM. Nothing was saved; reduce the document size."] = "计入换行符和 UTF-8 BOM 后，文件超过 12 MiB 限制。未保存任何内容，请减小文档。",
        ["Saving with the preserved line endings exceeds the 24 MiB UTF-8 session limit. Nothing was saved; reduce the session size."] = "保留原换行格式后，保存将超过 24 MiB 的 UTF-8 会话限制。未保存任何内容，请减少会话文档总大小。",
        ["Recovery plus startup documents exceeds the session limit. Stored drafts were preserved."] = "恢复草稿与已打开文档合计超过会话限制。原有草稿已保留。",
        ["A clipboard read is still pending. Nothing was pasted."] = "上一次剪贴板读取尚未结束，未粘贴任何内容。",
        ["Clipboard read timed out. Nothing was pasted; do not retry until the pending read finishes."] = "读取剪贴板超时，未粘贴任何内容。请等待读取结束后再重试。",
        ["Clipboard is busy. Nothing was pasted."] = "剪贴板正忙，未粘贴任何内容。请稍后重试。",
        ["Clipboard has no Unicode text. This menu does not paste images or formatted content."] = "剪贴板中没有 Unicode 文本。此菜单不粘贴图片或带格式内容。",
        ["Clipboard text is unavailable."] = "无法取得剪贴板文本。",
        ["Clipboard text allocation exceeds the bounded text limit."] = "剪贴板文本超过安全容量限制，未粘贴。",
        ["Clipboard text could not be locked."] = "无法安全读取剪贴板文本，请稍后重试。",
        ["Clipboard Unicode text is not terminated."] = "剪贴板文本格式不完整，无法安全粘贴。",
        ["Clipboard selection must contain 1 byte to 12 MiB of text."] = "请选择非空文本，大小须在 1 字节至 12 MiB 之间。",
        ["Clipboard selection contains NUL and cannot be copied safely. Nothing was cut."] = "选区包含空字符，无法安全复制。未剪切任何内容。",
        ["Clipboard selection exceeds 12 MiB."] = "选区文本超过 12 MiB 限制。",
        ["Clipboard selection exceeds the limit."] = "选区内容超过剪贴板安全容量限制。",
        ["Clipboard selection splits an invalid UTF-16 character. Select the whole character. Nothing was cut."] = "选区截断了 Unicode 字符，请选中完整字符。未剪切任何内容。",
        ["Save the active document before inserting images."] = "请先保存当前文档，再插入图片。",
        ["Save the document before dropping images."] = "请先保存文档，再拖入图片。",
        ["Choose at most 20 images."] = "每次最多选择 20 张图片。",
        ["Import 1 to 20 PNG/JPEG images."] = "每次可导入 1 至 20 张 PNG/JPEG 图片。",
        ["Image batch exceeds 16 MiB."] = "本批图片总大小超过 16 MiB 限制。",
        ["Image batch input exceeds 16 MiB."] = "本批图片输入总大小超过 16 MiB 限制。",
        ["Image batch exceeds output budget."] = "本批图片转换后总大小超过 16 MiB 限制。",
        ["Image batch exceeds 32 MP decode budget."] = "本批图片总像素超过 3200 万解码限制。",
        ["Drop only Markdown files or only PNG/JPEG images. Mixed Markdown/image drops are rejected."] = "请只拖入 Markdown 文件或只拖入 PNG/JPEG 图片，不能混合拖入。",
        ["File drop expired or was already used. Drop the files again."] = "文件拖入操作已过期或已使用，请重新拖入文件。",
        ["Drop requires 1 to 20 native Markdown files."] = "每次请拖入 1 至 20 个本地 Markdown 文件。",
        ["Image drop expired."] = "图片拖入操作已过期，请重新拖入。",
        ["Document changed while choosing images. Retry."] = "选择图片期间文档已改变，请重新选择。",
        ["Document changed while preparing Word export. Retry."] = "准备 Word 导出期间文档已改变，请重试。",
        ["Document changed before Word export was saved. Retry."] = "保存 Word 导出前文档已改变，请重试。",
        ["Document changed during HTML export."] = "HTML 导出期间文档已改变，请重试。",
        ["Document changed before export was saved."] = "保存导出文件前文档已改变，请重试。",
        ["Export exceeds prototype 8 MB limit."] = "导出内容超过原型的 8 MiB 限制。",
        ["Unsupported export format."] = "不支持此导出格式。",
        ["External link confirmation expired because the page changed."] = "页面已改变，外链确认已过期。请重新点击链接并确认。",
        ["Active/embedded content was removed."] = "已移除活动内容和嵌入内容。",
        ["Math is exported as readable source, not typeset formulas."] = "公式将导出为可阅读的源码，而不是排版后的公式。",
        ["A formula was omitted because its original TeX was unavailable; flattened visual text is not a reliable formula."] = "部分公式缺少原始 TeX，已省略；直接提取显示文字无法可靠还原公式。",
        ["Only bounded embedded PNG images are supported. SVG/Mermaid, other images and local images are omitted with a label."] = "仅支持符合容量限制的内嵌 PNG 图片。SVG/Mermaid、不支持的图片及未嵌入的本地图片将用文字标记代替。",
        ["SVG/MathML is reduced to text."] = "SVG/MathML 内容将简化为文字。",
        ["Prototype export uses fixed styles; interactive links, custom styling and exact editor layout are not preserved."] = "原型导出使用固定样式，不保留可点击链接、自定义样式或编辑器的精确排版。",
        ["Only PNG and JPEG images are supported."] = "仅支持 PNG 和 JPEG 图片。",
        ["Image exceeds 4 MiB input limit."] = "图片输入大小超过 4 MiB 限制。",
        ["Image outside document directory."] = "图片位于文档目录之外，已拒绝访问。",
        ["Image links and junctions are blocked."] = "不允许通过符号链接或目录联接读取图片。",
        ["Image decoding or bounded PNG encoding failed."] = "图片解码或转换失败，请检查图片格式、完整性和容量限制。",
        ["PDF page exceeds the current 1.9 MB rendered-content limit."] = "PDF 渲染内容超过当前 190 万字节限制，请减小文档。",
        ["PDF output exceeds 64 MB."] = "PDF 导出结果超过 64 MiB 限制。",
        ["PNG export exceeds the prototype 1,900,000-byte UTF-8 page limit. Reduce document size or use HTML."] = "PNG 导出页面超过 190 万字节的 UTF-8 限制，请减小文档或导出为 HTML。",
        ["PNG content exceeds the bounded capture area. Use PDF instead."] = "PNG 内容超出允许的截图范围，请改用 PDF。",
        ["PNG exceeds 1100 x 12000 / 16 million pixel limit. Use PDF instead."] = "PNG 超出 1100 × 12000 像素或 1600 万总像素限制，请改用 PDF。",
        ["PNG layout changed during capture. Retry export."] = "截图期间页面排版发生变化，请重新导出。",
        ["Persistence file too large; preserved."] = "数据文件超过容量限制，原文件已保留。",
        ["Recovery size limit exceeded."] = "恢复草稿超过单文档 12 MiB 或会话 24 MiB 限制。",
    };
    internal static string Text(string message)
    {
        if (Known.TryGetValue(message, out var translated)) return translated;
        // Existing Chinese validation messages are already user-facing. Never render arbitrary
        // exception text here: it can expose English runtime text, paths or document contents.
        if (message.Any(c => c >= '\u4e00' && c <= '\u9fff')) return message;
        Debug.WriteLine(message);
        return "操作未完成：内容、权限或当前状态未通过安全检查。请检查后重试。";
    }
    internal static string Error(Exception error)
    {
        Debug.WriteLine(error); // Original type, message and stack remain available to local debugging.
        if (Known.TryGetValue(error.Message, out var translated)) return translated;
        var message = error switch
        {
            FileNotFoundException or DirectoryNotFoundException => "找不到文件或目录，请确认路径仍然有效。",
            UnauthorizedAccessException => "无法访问此文件或目录，请检查读写权限。",
            DecoderFallbackException => "文件不是有效的 UTF-8 文本，请确认文件编码。",
            EncoderFallbackException => "文本包含不完整的 Unicode 字符，请检查文本。",
            OperationCanceledException => "操作已取消。",
            TimeoutException => "操作超时，请稍后重试。",
            IOException => "文件或数据操作未完成，请检查文件占用、可用空间以及格式和容量限制。",
            _ => "操作未完成，请重试；若仍失败，请记录错误代码以便排查。"
        };
        return message + $"（错误代码：0x{error.HResult:X8}）";
    }
}
