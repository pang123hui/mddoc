'use strict';
// This message applies only to the document atomic-write boundary, before its
// in-memory saved baseline is committed. Do not use it for later prefs failures.
function documentWriteError(cause){
 const code=typeof cause?.code==='string'&&/^[A-Z0-9_]{1,24}$/.test(cause.code)?cause.code:'UNKNOWN';
 const reason=['EPERM','EACCES','EBUSY'].includes(code)?'文件可能被其他程序占用，或目标没有写入权限。':code==='ENOSPC'?'磁盘可用空间不足。':code==='ENOENT'?'目标文件夹不存在或已被移动。':'写入目标文件时发生错误。';
 const error=new Error(`保存未完成（${code}）。${reason}编辑内容仍保留在当前标签，请勿直接退出。请检查目标文件后重试，或使用“另存为”保存到其他位置。`,{cause});
 error.code=code;return error;
}
module.exports={documentWriteError};
