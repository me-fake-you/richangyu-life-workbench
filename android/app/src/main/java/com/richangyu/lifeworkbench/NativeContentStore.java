package com.richangyu.lifeworkbench;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import org.json.JSONObject;

/** One encrypted value keeps the payload and the exact image copy together across process death. */
final class NativeContentStore {
    private final SharedPreferences prefs;
    private final String scope;
    private String cached;
    private JSONObject pending;

    NativeContentStore(Context context,String scope){
        if(scope==null||!scope.matches("[0-9a-f]{64}"))throw new IllegalArgumentException("Invalid content scope");
        this.scope=scope;
        prefs=context.getSharedPreferences("content_submissions_v1",Context.MODE_PRIVATE);
    }

    boolean hasPending(){return prefs.contains(scope);}

    private JSONObject envelope()throws Exception{
        String raw=prefs.getString(scope,null);
        if(raw==null||raw.length()>1300000)throw new IllegalStateException();
        if(!raw.equals(cached)){
            String value=NativeProtectedStorage.read(prefs,scope,"content","");
            if(value.length()>760000)throw new IllegalStateException();
            pending=new JSONObject(value);
            cached=raw;
        }
        return pending;
    }

    JSONObject read(){
        try{
            JSONObject body=envelope(),item=body.getJSONObject("request");
            if(!WorkbenchTaskWritePolicy.requestId(item.optString("requestId"))||
                !WorkbenchContentPolicy.action(item.optString("action"))||
                item.optJSONObject("payload")==null||item.optString("expectedAccount").isEmpty())return null;
            return item;
        }catch(Exception ignored){return null;}
    }

    boolean save(JSONObject item,NativeNutritionPhotoPicker.Photo photo){
        if(hasPending()||item==null||item.toString().length()>50000)return false;
        try{
            JSONObject body=new JSONObject().put("request",item);
            if("photo.create".equals(item.optString("action"))){
                if(photo==null||!WorkbenchNutritionPhotoPolicy.validJpeg(photo.jpeg)||
                    !WorkbenchContentPolicy.sha(photo.jpeg).equals(item.getJSONObject("payload").optString("sha256")))return false;
                body.put("image",Base64.encodeToString(photo.jpeg,Base64.NO_WRAP));
            }
            return NativeProtectedStorage.write(prefs,scope,"content",body.toString());
        }catch(Exception ignored){return false;}
    }

    NativeNutritionPhotoPicker.Photo photo(){
        JSONObject item=read();
        if(item==null||!"photo.create".equals(item.optString("action")))return null;
        try{
            byte[] bytes=Base64.decode(envelope().getString("image"),Base64.NO_WRAP);
            if(!WorkbenchNutritionPhotoPolicy.validJpeg(bytes)||
                !WorkbenchContentPolicy.sha(bytes).equals(item.getJSONObject("payload").optString("sha256")))return null;
            return NativeNutritionPhotoPicker.Photo.fromPending(bytes);
        }catch(Exception ignored){return null;}
    }

    @SuppressLint("ApplySharedPref")
    boolean clear(String id){
        JSONObject item=read();
        if(item==null||!id.equals(item.optString("requestId"))||!prefs.edit().remove(scope).commit())return false;
        pending=null;cached=null;
        return true;
    }
}
