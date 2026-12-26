package com.richangyu.lifeworkbench;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;

/** One unresolved command per workspace, account and sensitivity class. No PIN or grant is persisted. */
final class NativeSecureQueue {
    private final String scope;
    private final SharedPreferences prefs;
    NativeSecureQueue(Context ctx,String workspace,boolean vault) {
        if(workspace==null||!workspace.matches("[0-9a-f]{64}"))throw new IllegalArgumentException("Invalid account");
        scope=(vault?"vault:":"desk:")+workspace;
        prefs=ctx.getSharedPreferences("protected_commands_v1",Context.MODE_PRIVATE);
    }
    boolean pending(){return prefs.contains(scope);}
    @SuppressLint("ApplySharedPref")
    synchronized boolean put(JSONObject body) {
        if(pending() || body==null || body.has("grant") || body.has("pin"))return false;
        try{
            byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
            if(bytes.length>("receipt.create".equals(body.optString("action"))?730000:30000))return false;
            String result=NativeProtectedStorage.seal(scope,bytes);
            return prefs.edit().putString(scope,result).commit();
        }catch(Exception ignored){return false;}
    }
    JSONObject read(){
        try{
            String raw=prefs.getString(scope,"");
            if(raw==null||raw.length()>980000)return null;
            JSONObject body=new JSONObject(new String(NativeProtectedStorage.open(scope,raw),StandardCharsets.UTF_8));
            if(!WorkbenchTaskWritePolicy.requestId(body.optString("requestId")) || body.optJSONObject("payload")==null ||
                body.optString("action").startsWith("vault.")!=scope.startsWith("vault:"))return null;
            return body;
        }catch(Exception ignored){return null;}
    }
    @SuppressLint("ApplySharedPref")
    synchronized boolean clear(String id) {
        JSONObject body=read();return body!=null && id.equals(body.optString("requestId")) && prefs.edit().remove(scope).commit();
    }
}
