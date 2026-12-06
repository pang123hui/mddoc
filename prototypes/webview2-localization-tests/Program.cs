using System.Text;
using MdDocPrototype;
int checks = 0;
void Check(bool result) { if (!result) throw new Exception("Localization assertion failed: " + checks); checks++; }
var known = new[] {
 "External modification conflict. Original file was not overwritten. Use Save As.",
 "Encoded document exceeds the 12 MiB file limit including line endings and UTF-8 BOM. Nothing was saved; reduce the document size.",
 "Saving with the preserved line endings exceeds the 24 MiB UTF-8 session limit. Nothing was saved; reduce the session size.",
 "Clipboard read timed out. Nothing was pasted; do not retry until the pending read finishes.",
 "Clipboard selection splits an invalid UTF-16 character. Select the whole character. Nothing was cut."
};
foreach (var original in known) { var result = UserMessages.Error(new IOException(original)); Check(result.Any(c => c >= '\u4e00' && c <= '\u9fff')); Check(!result.Contains(original)); Check(!result.Contains("错误代码")); }
Check(UserMessages.Error(new IOException(known[0])).Contains("未覆盖原文件"));
Check(UserMessages.Error(new IOException(known[1])).Contains("12 MiB"));
Check(UserMessages.Error(new IOException(known[2])).Contains("24 MiB"));
Check(UserMessages.Text("Active/embedded content was removed.") == "已移除活动内容和嵌入内容。");
Check(UserMessages.Text("Prototype export uses fixed styles; interactive links, custom styling and exact editor layout are not preserved.").Contains("不保留可点击链接"));
foreach (var error in new Exception[] { new IOException("PRIVATE_ENGLISH_PATH"), new InvalidOperationException("PRIVATE_ENGLISH_PATH"), new UnauthorizedAccessException("PRIVATE_ENGLISH_PATH"), new FileNotFoundException("PRIVATE_ENGLISH_PATH"), new DecoderFallbackException("PRIVATE_ENGLISH_PATH"), new OperationCanceledException("PRIVATE_ENGLISH_PATH") }) { var result = UserMessages.Error(error); Check(!result.Contains("PRIVATE_ENGLISH_PATH")); Check(result.Contains("错误代码")); }
Check(UserMessages.Text("Unrecognized renderer failure").Contains("操作未完成"));
Check(UserMessages.Text("粘贴后将超过 24 MiB 会话容量限制，未粘贴任何内容。").Contains("未粘贴"));
Check(UserMessages.Error(new IOException("File drop expired or was already used. Drop the files again.")) == "文件拖入操作已过期或已使用，请重新拖入文件。");
Check(UserMessages.Error(new IOException("Drop requires 1 to 20 native Markdown files.")) == "每次请拖入 1 至 20 个本地 Markdown 文件。");
Console.WriteLine($"Chinese UI boundary: {checks} checks passed. No windows or OS clipboard access.");
