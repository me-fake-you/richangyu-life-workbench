package com.richangyu.lifeworkbench;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.Closeable;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Document transfers use the Storage Access Framework. No cookie extraction,
 * broad storage permission, network URL from a document, or persistent URI grant.
 * At most 96 KiB is sent per bridge turn. Imports keep one immutable browser Blob
 * across preview and confirmation. Exports use backpressure from the output stream.
 */
final class NativeBackupTransfer {
    interface Listener {
        boolean active();
        void progress(String message);
        void preview(JSONObject value);
        void finish(String message,boolean success);
    }
    private interface Reply {void done(JSONObject packet)throws Exception;}
    private final AppCompatActivity activity;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService io=Executors.newSingleThreadExecutor();
    private final ActivityResultLauncher<Intent> picker;
    private MobileApiBridge bridge;
    private String name,methodKey,endpoint,mime,account,proof,stamp;
    private InputStream input;
    private OutputStream output;
    private Listener listener;
    private int sequence;
    private long bytes,limitAt;
    private boolean importing,choosing,restoring;
    private static final int CHUNK=98304, MAX_IMPORT=24*1024*1024;
    NativeBackupTransfer(AppCompatActivity ctx){
        activity=ctx;picker=ctx.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(),this::selected);
    }
    private static String q(String s){return JSONObject.quote(s);}
    private boolean live(int n){return sequence==n&&listener!=null&&listener.active();}
    boolean choosing(){return choosing;}
    boolean active(){return listener!=null;}
    private boolean prepare(MobileApiBridge client,String actor,String grant,Listener target){
        if(choosing||listener!=null){target.finish("请先完成上一次文件操作。",false);return false;}
        sequence++;listener=target;bridge=client;account=actor;proof=grant;bytes=0;restoring=false;stamp="";
        methodKey="__rcyFile"+UUID.randomUUID().toString().replace("-","");
        return true;
    }
    void export(MobileApiBridge client,String actor,String grant,String format,String date,Listener target){
        if(!"json".equals(format)&&!"tar".equals(format))return;
        if(!prepare(client,actor,grant,target))return;
        endpoint="/api/backup?format="+format+"&includePrivate="+(!grant.isEmpty());
        mime="tar".equals(format)?"application/x-tar":"application/json";
        name="richangyu-"+date+"."+format;choose(false);
    }
    void document(MobileApiBridge client,String actor,JSONObject item,Listener target){
        String id=item.optString("id"),version=item.optString("revision"),type=item.optString("type");
        if(!WorkbenchContentPolicy.id(id)||!WorkbenchTaskWritePolicy.revision(version)||!Arrays.asList("image/jpeg","image/webp","image/png","application/pdf").contains(type)){
            target.finish("暂不支持该票据格式。",false);return;
        }
        if(!prepare(client,actor,"",target))return;
        endpoint="/api/mobile-document?id="+id+"&revision="+version;
        mime=type;name="receipt-"+id.substring(0,Math.min(id.length(),12))+"."+type.substring(type.indexOf('/')+1);choose(false);
    }
    void inspect(MobileApiBridge client,String actor,String grant,Listener target){
        if(!prepare(client,actor,grant,target))return;
        endpoint="/api/backup";mime="*/*";name="";choose(true);
    }
    private void choose(boolean open){
        importing=open;choosing=true;
        Intent intent=new Intent(open?Intent.ACTION_OPEN_DOCUMENT:Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType(mime);
        if(!open)intent.putExtra(Intent.EXTRA_TITLE,name);
        try{picker.launch(intent);}catch(Exception e){choosing=false;finish("无法打开系统文件选择器。",false);}
    }
    private void selected(ActivityResult result){
        choosing=false;final int n=sequence;
        if(!live(n)){detach();return;}
        Intent intent=result.getData();Uri uri=intent==null?null:intent.getData();
        if(result.getResultCode()!=Activity.RESULT_OK||uri==null){finish("已取消文件操作。",false);return;}
        if(!"content".equals(uri.getScheme())){finish("请选择系统文件提供器中的文件。",false);return;}
        listener.progress(importing?"正在读取文件，尚未恢复…":"正在生成文件，请保持应用在前台…");
        io.execute(()->{
            try{
                if(importing){
                    InputStream stream=activity.getContentResolver().openInputStream(uri);
                    if(stream==null)throw new java.io.IOException();
                    main.post(()->{if(!live(n)){closeStream(stream);return;}input=stream;startInput(n);});
                }else{
                    OutputStream stream=activity.getContentResolver().openOutputStream(uri,"wt");
                    if(stream==null)throw new java.io.IOException();
                    main.post(()->{if(!live(n)){closeStream(stream);return;}output=stream;startOutput(n);});
                }
            }catch(Exception e){main.post(()->{if(live(n))finish("文件无法读写，请选择可用的位置重试。",false);});}
        });
    }
    private void evaluate(String script,Reply reply){
        final int n=sequence;if(!live(n))return;
        String code="const key="+q(methodKey)+";const x=window[key];"+script;
        bridge.transfer(code,result->{
            if(!live(n))return;
            try{
                if(result==null||result.length()>400000)throw new IllegalArgumentException();
                JSONObject packet=new JSONObject(result);
                if(packet.has("error")){String msg=packet.optString("error");finish(msg.length()>180?"文件传输未完成。":msg,false);return;}
                reply.done(packet);
            }catch(Exception e){finish(restoring?"恢复结果未确认，请先刷新历史核对。":"文件传输未完成，请勿使用未完成的文件。",false);}
        });
    }
    private String headers(){
        return "{'x-rcy-account':encodeURIComponent("+q(account)+"),'x-rcy-grant':"+q(proof)+"}";
    }
    private String initial(){
        return "const s=window[key]={state:'waiting',ctl:new AbortController(),parts:[],size:0};";
    }
    private void startOutput(int n){
        limitAt=android.os.SystemClock.elapsedRealtime()+300000L;
        String js=initial()
            +"fetch("+q(endpoint)+",{headers:"+headers()+",credentials:'include',cache:'no-store',redirect:'error',signal:s.ctl.signal})"
            +".then(async r=>{if(!r.ok||r.url!==location.origin+"+q(endpoint)+"||!r.body||!(r.headers.get('content-type')||'').split(';')[0].trim().includes("+q(mime)+"))"
            +"{s.state='error';return;}s.reader=r.body.getReader();s.expected=Number(r.headers.get('x-rcy-archive-bytes')||(!r.headers.get('content-encoding')&&r.headers.get('content-length'))||0);s.state='ready';})"
            +".catch(()=>s.state='error');return {ok:true};";
        evaluate(js,v->readOutput(n));
    }
    private void readOutput(int n){
        if(!live(n))return;
        if(android.os.SystemClock.elapsedRealtime()>limitAt){finish("下载超时，请勿使用不完整的文件。",false);return;}
        evaluate("if(!x||x.state==='error')return {error:'下载中断或授权已过期，请重新选择。'};"
            +"if(x.state==='end')return {end:true,total:x.expected};"
            +"if(x.state==='ready'&&!x.bytes){x.state='waiting';x.reader.read().then(r=>{if(r.done){x.state='end';return;}"
            +"x.bytes=r.value;x.state='ready';}).catch(()=>x.state='error');}"
            +"if(!x.bytes)return {wait:true};"
            +"const b=x.bytes.subarray(0,98304);x.bytes=x.bytes.length>b.length?x.bytes.subarray(b.length):null;"
            +"let raw='';for(let i=0;i<b.length;i+=8192)raw+=String.fromCharCode(...b.subarray(i,i+8192));"
            +"return {data:btoa(raw)};",packet->{
                if(packet.optBoolean("wait")){main.postDelayed(()->readOutput(n),24);return;}
                final boolean end=packet.optBoolean("end");
                final long expected=packet.optLong("total",0);
                final byte[] b=end?new byte[0]:Base64.decode(packet.getString("data"),Base64.NO_WRAP);
                if(b.length>CHUNK||(!end&&b.length==0))throw new IllegalArgumentException();
                final OutputStream stream=output;
                io.execute(()->{
                    try{
                        if(end){stream.flush();stream.close();}else stream.write(b);
                        main.post(()->{
                            if(!live(n))return;
                            bytes+=b.length;
                            if(end){
                                output=null;boolean ok=bytes>0&&(expected<=0||bytes==expected);
                                finish(ok?"文件已导出，共 "+Math.max(1,(bytes+1023)/1024)+" KB。":"文件不完整，请重新导出。",ok);
                            }else{
                                limitAt=android.os.SystemClock.elapsedRealtime()+120000L;
                                listener.progress("已写入 "+Math.max(1,(bytes+1023)/1024)+" KB");
                                readOutput(n);
                            }
                        });
                    }catch(Exception e){main.post(()->{if(live(n))finish("无法写入，请检查剩余空间。文件未完成。",false);});}
                });
            });
    }
    private void startInput(int n){
        evaluate(initial()+"return {ok:true};",v->readInput(n));
    }
    private void readInput(int n){
        if(!live(n))return;
        final InputStream stream=input;
        io.execute(()->{
            try{
                byte[] b=new byte[CHUNK];int read=stream.read(b);String encoded=read>0?Base64.encodeToString(b,0,read,Base64.NO_WRAP):"";
                main.post(()->{
                    if(!live(n))return;
                    if(read<0){
                        if(bytes==0){finish("备份文件是空的。",false);return;}
                        closeLater(input);input=null;upload(n,false);return;
                    }
                    bytes+=read;
                    if(bytes>MAX_IMPORT){finish("手机单次导入支持 24 MB 以内的备份，较大的文件请在网页端分批处理。",false);return;}
                    listener.progress("已读取 "+((bytes+1023)/1024)+" KB，尚未写入");
                    evaluate("if(!x)throw new Error();const b=Uint8Array.from(atob("+q(encoded)+"),c=>c.charCodeAt(0));"
                        +"x.parts.push(b);x.size+=b.length;return {size:x.size};",v->{
                            if(v.getLong("size")!=bytes)throw new IllegalArgumentException();readInput(n);
                        });
                });
            }catch(Exception e){main.post(()->{if(live(n))finish("读取文件失败，请重新选择。",false);});}
        });
    }
    void restore(){
        if(!live(sequence)||restoring||stamp==null||!stamp.matches("[a-f0-9]{64}"))return;
        restoring=true;upload(sequence,true);
    }
    private void upload(int n,boolean save){
        if(!live(n))return;
        listener.progress(save?"正在合并，已存在的记录会保留…":"正在核对备份内容…");
        limitAt=android.os.SystemClock.elapsedRealtime()+180000L;
        String action=save?"restore":"preview";
        String js="if(!x||x.size!=="+bytes+")throw new Error();"
            +"if(!x.blob){const b=x.parts[0];const json=b&&[123,32,9,10,13].includes(b[0]);x.filename=json?'data.json':'backup.tar';"
            +"x.blob=new Blob(x.parts);x.parts=[];}const f=new FormData();f.set('action',"+q(action)+");f.set('backup',x.blob,x.filename);"
            +(save?"f.set('strategy','skip');f.set('confirmation','RESTORE');f.set('previewStamp',"+q(stamp)+");":"")
            +"x.state='waiting';fetch('/api/backup',{method:'POST',credentials:'include',headers:"+headers()+",cache:'no-store',redirect:'error',signal:x.ctl.signal,body:f})"
            +".then(async r=>{if(r.url!==location.origin+'/api/backup')throw new Error();x.result=await r.json();"
            +"if(!r.ok&&!x.result.error)x.result={error:'操作未完成。'};x.state='done';}).catch(()=>x.state='error');return {ok:true};";
        evaluate(js,v->poll(n,save));
    }
    private void poll(int n,boolean save){
        if(!live(n))return;
        if(android.os.SystemClock.elapsedRealtime()>limitAt){finish(save?"恢复超时，请核对备份历史。":"预览超时，未提交恢复。",false);return;}
        evaluate("if(!x||x.state==='error')throw new Error();return x.state==='done'?x.result:{wait:true};",packet->{
            if(packet.optBoolean("wait")){main.postDelayed(()->poll(n,save),200);return;}
            if(!save){
                JSONObject p=packet.getJSONObject("preview");stamp=p.getString("stamp");
                if(!stamp.matches("[a-f0-9]{64}"))throw new IllegalArgumentException();
                listener.preview(p);
            }else{
                JSONObject applied=packet.getJSONObject("restored"),kept=packet.getJSONObject("skipped");
                int missing=packet.optInt("missingFiles",0),unsupported=packet.optInt("unsupportedRows",0);
                finish("已合并 "+applied.getInt("rows")+" 行和 "+applied.getInt("files")+" 个文件。跳过 "+kept.getInt("rows")+" 行、"+kept.getInt("files")+" 个文件。"
                    +(missing>0?"缺少 "+missing+" 个附件。":"")+(unsupported>0?"另有 "+unsupported+" 行版本不兼容。":""),true);
            }
        });
    }
    private static void closeStream(Closeable stream){if(stream!=null)try{stream.close();}catch(Exception ignored){}}
    private void closeLater(Closeable stream){if(stream!=null&&!io.isShutdown())io.execute(()->closeStream(stream));}
    private void finish(String msg,boolean ok){Listener old=listener;detach();if(old!=null&&old.active())old.finish(msg,ok);}
    void detach(){
        sequence++;main.removeCallbacksAndMessages(null);
        if(bridge!=null&&methodKey!=null)bridge.transfer("const k="+q(methodKey)+";const x=window[k];if(x){x.ctl.abort();delete window[k];}return {ok:true};",v->{});
        listener=null;bridge=null;methodKey=null;account=null;proof=null;stamp=null;
        closeLater(input);closeLater(output);input=null;output=null;
    }
    void destroy(){detach();io.shutdown();}
}
