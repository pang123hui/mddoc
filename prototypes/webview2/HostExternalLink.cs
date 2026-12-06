using System.Diagnostics;
using System.Text.Json;
namespace MdDocPrototype;
sealed partial class Host
{
 object OpenExternalLink(JsonElement args)
 {
  if(args.GetArrayLength()!=1)throw new IOException("Invalid external link request.");var pageGeneration=navigationGeneration;var approved=ExternalLinkPolicy.Validate(Str(args,0,ExternalLinkPolicy.MaxLength));
  using var dialog=new Form{Text="确认在系统浏览器打开外链",Width=620,Height=370,FormBorderStyle=FormBorderStyle.FixedDialog,MaximizeBox=false,MinimizeBox=false,ShowInTaskbar=false,StartPosition=FormStartPosition.CenterParent};
  var layout=new TableLayoutPanel{Dock=DockStyle.Fill,ColumnCount=1,RowCount=3,Padding=new Padding(14)};layout.RowStyles.Add(new RowStyle(SizeType.Absolute,62));layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));layout.RowStyles.Add(new RowStyle(SizeType.Absolute,44));
  layout.Controls.Add(new Label{Text="目标主机："+approved.Host+"\n将离开离线编辑器。请核对完整地址；不自动接受网站条款或权限。",Dock=DockStyle.Fill,AutoEllipsis=false},0,0);
  layout.Controls.Add(new TextBox{Text=approved.Url,ReadOnly=true,Multiline=true,ScrollBars=ScrollBars.Vertical,Dock=DockStyle.Fill,WordWrap=true,AccessibleName="已验证的完整外部URL"},0,1);
  var buttons=new FlowLayoutPanel{Dock=DockStyle.Fill,FlowDirection=FlowDirection.RightToLeft};var cancel=new Button{Text="取消",DialogResult=DialogResult.Cancel,AutoSize=true};var open=new Button{Text="打开浏览器(&O)",DialogResult=DialogResult.OK,AutoSize=true};buttons.Controls.Add(cancel);buttons.Controls.Add(open);layout.Controls.Add(buttons,0,2);dialog.Controls.Add(layout);dialog.AcceptButton=cancel;dialog.CancelButton=cancel;dialog.Shown+=(_,_)=>cancel.Focus();
  if(dialog.ShowDialog(this)!=DialogResult.OK)return false;
  if(IsDisposed||imageLifetime.IsCancellationRequested||navigationGeneration!=pageGeneration||web.CoreWebView2?.Source!=Origin)throw new IOException("External link confirmation expired because the page changed.");
  Process.Start(new ProcessStartInfo(approved.Url){UseShellExecute=true});return true;
 }
}
