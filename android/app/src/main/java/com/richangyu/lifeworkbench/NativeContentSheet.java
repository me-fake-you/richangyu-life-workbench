package com.richangyu.lifeworkbench;
import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.Dialog;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.text.InputFilter;
import android.text.InputType;
import android.util.Base64;
import android.view.View;
import android.view.Gravity;
import android.view.Window;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Spinner;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import java.io.ByteArrayOutputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Set;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Native content UI; selected image data stays in memory except an explicitly submitted pending upload. */
final class NativeContentSheet {
    interface Host{
        String accountScope(); boolean readsAllowed(); boolean writesBlocked();
        void onSaved(); void onClosed(); void onAuthRequired();
        void pickPhoto(boolean camera,NativeNutritionPhotoPicker.Callback callback);
    }
    private interface Value{Object get() throws Exception;}
    private final AppCompatActivity activity; private final MobileApiBridge bridge;
    private final Host host; private final String origin,scope; private final NativeContentStore store;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private String photoFilter="",photoFilterLabel="全部照片";
    private String mode,tableId="",account="",lastOutcome=""; private boolean trash,busy,closed;private int page,generation;
    private JSONObject snapshot;private AlertDialog editor,confirmation,imageDialog;private Dialog dialog,picker;private ScrollView scroll;
    private LinearLayout results,pending;private TextView state,heading;private Button refresh,create,previous,next,back,bin;
    private Bitmap image;private ImageView activeImage,selectedPreview;private NativeNutritionPhotoPicker.Photo selected;
    NativeContentSheet(AppCompatActivity activity,MobileApiBridge bridge,String origin,String mode,Host host){
        this.activity=activity;this.bridge=bridge;this.origin=origin;this.mode=mode;this.host=host;scope=host.accountScope();store=new NativeContentStore(activity,scope);
    }
    private int dp(int x){return NativeUi.dp(activity,x);}
    private boolean allowed(){return !closed&&scope.equals(host.accountScope())&&host.readsAllowed();}
    private boolean writable(){return allowed()&&!busy&&!host.writesBlocked()&&snapshot!=null&&snapshot.optBoolean("actions")&&!account.isEmpty()&&!store.hasPending();}
    private TextView label(String text,int size,boolean bold){TextView t=NativeUi.label(activity,text,size,NativeUi.INK,bold);t.setPadding(0,dp(6),0,dp(6));return t;}
    private String endpoint(){return "/api/mobile-content?mode="+mode+("rows".equals(mode)?"&table="+tableId:"")+"&page="+page+("rows".equals(mode)?"&trash="+(trash?"1":"0"):"")+("photos".equals(mode)&&!photoFilter.isEmpty()?"&filter="+photoFilter:"");}
    private void navigateBack(){
        if(!"rows".equals(mode)){close();return;}
        if(busy)return;
        if(trash)trash=false;
        else {mode="tables";tableId="";}
        page=0;
        load();
    }
    private String caption(){
        return "photos".equals(mode)?"相册与照片":"tables".equals(mode)?"表格与专题":trash?"回收站":"表格详情";
    }
    void show(){
        dialog=new Dialog(activity,android.R.style.Theme_Material_Light_NoActionBar);
        LinearLayout shell=NativeUi.column(activity);
        shell.setBackgroundColor(NativeUi.PAPER);
        LinearLayout bar=new LinearLayout(activity);
        bar.setGravity(Gravity.CENTER_VERTICAL);bar.setPadding(dp(12),dp(6),dp(12),dp(6));
        back=NativeUi.button(activity,"返回",false);back.setOnClickListener(v->navigateBack());
        bar.addView(back,new LinearLayout.LayoutParams(-2,-2));
        heading=label(caption(),20,true);heading.setGravity(Gravity.CENTER);bar.addView(heading,new LinearLayout.LayoutParams(0,-2,1));
        refresh=NativeUi.button(activity,"刷新",false);refresh.setOnClickListener(v->load());bar.addView(refresh,new LinearLayout.LayoutParams(-2,-2));
        shell.addView(bar);
        scroll=new ScrollView(activity);scroll.setFillViewport(true);
        LinearLayout body=NativeUi.column(activity);body.setPadding(dp(18),dp(8),dp(18),dp(20));
        pending=NativeUi.column(activity);body.addView(pending);
        create=NativeUi.button(activity,"新增",true);create.setOnClickListener(v->{
            if("photos".equals(mode))choosePhoto();else if("tables".equals(mode))tableForm(null);else rowForm(null);
        });body.addView(create);
        bin=NativeUi.button(activity,"查看回收站",false);bin.setOnClickListener(v->{if(!busy){trash=!trash;page=0;load();}});
        body.addView(bin);
        results=NativeUi.column(activity);body.addView(results);
        LinearLayout paging=new LinearLayout(activity);paging.setPadding(0,dp(12),0,0);
        previous=NativeUi.button(activity,"上一页",false);next=NativeUi.button(activity,"下一页",false);
        previous.setOnClickListener(v->{if(!busy&&page>0){page--;load();}});
        next.setOnClickListener(v->{if(!busy&&snapshot!=null&&!snapshot.isNull("nextPage")){page++;load();}});
        paging.addView(previous,new LinearLayout.LayoutParams(0,-2,1));
        paging.addView(next,new LinearLayout.LayoutParams(0,-2,1));body.addView(paging);
        scroll.addView(body);shell.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        state=label("",14,false);state.setBackgroundColor(NativeUi.MINT);state.setPadding(dp(18),dp(10),dp(18),dp(10));
        state.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);shell.addView(state);
        dialog.setContentView(shell);
        Window window=dialog.getWindow();
        if(window!=null){
            WindowCompat.setDecorFitsSystemWindows(window,false);
            WindowCompat.getInsetsController(window,shell).setAppearanceLightStatusBars(true);
            WindowCompat.getInsetsController(window,shell).setAppearanceLightNavigationBars(true);
        }
        ViewCompat.setOnApplyWindowInsetsListener(shell,(v,i)->{
            Insets in=i.getInsets(WindowInsetsCompat.Type.systemBars()|WindowInsetsCompat.Type.displayCutout()|WindowInsetsCompat.Type.ime());
            v.setPadding(in.left,in.top,in.right,in.bottom);return i;
        });
        dialog.setOnKeyListener((d,key,event)->{
            if(key!=android.view.KeyEvent.KEYCODE_BACK || !"rows".equals(mode))return false;
            if(event.getAction()==android.view.KeyEvent.ACTION_UP)navigateBack();
            return true;
        });
        dialog.setOnDismissListener(d->close());dialog.show();ViewCompat.requestApplyInsets(shell);load();
    }
    private boolean auth(JSONObject envelope){
        int code=envelope.optInt("status");if(code==401||code==403||envelope.optString("type").contains("text/html")){close();host.onAuthRequired();return true;}return false;
    }
    private void load(){
        if(busy)return;if(!allowed()){close();return;}busy=true;snapshot=null;account="";refresh.setEnabled(false);scroll.scrollTo(0,0);tell("正在读取…");render();
        final int ticket=++generation;final String path=endpoint();
        bridge.request(path,null,envelope->{
            if(closed||ticket!=generation)return;busy=false;refresh.setEnabled(true);if(!allowed()){close();return;}if(auth(envelope))return;
            if(!WorkbenchContentPolicy.response(envelope.optInt("status"),envelope.optString("type"),envelope.optString("url"),origin,path)){tell("未读取成功，不代表没有内容。请检查连接或工作台版本。");render();return;}
            try{JSONObject p=new JSONObject(envelope.getString("body"));JSONArray items=p.getJSONArray("items"),fields=p.getJSONArray("fields");
                if(p.getInt("schemaVersion")!=1||!mode.equals(p.getString("mode"))||p.getInt("page")!=page||items.length()>50||fields.length()>12||
                    !scope.equals(WorkbenchOperationPolicy.scope(origin,p.getJSONObject("user").getString("email")))||
                    (!p.isNull("nextPage")&&(page>=999||p.getInt("nextPage")!=page+1)))throw new IllegalArgumentException("Content schema mismatch");
                if("rows".equals(mode)&&(!tableId.equals(p.getJSONObject("table").getString("id"))||!WorkbenchTaskWritePolicy.revision(p.getJSONObject("table").getString("revision"))||p.getBoolean("trash")!=trash))throw new IllegalArgumentException("Table mismatch");
                for(int i=0;i<items.length();i++){JSONObject row=items.getJSONObject(i);if(!WorkbenchContentPolicy.id(row.getString("id"))||!WorkbenchTaskWritePolicy.revision(row.getString("revision")))throw new IllegalArgumentException("Invalid row");}
                Set<String> names=new HashSet<>();for(int i=0;i<fields.length();i++){JSONObject f=fields.getJSONObject(i);if(!WorkbenchContentPolicy.id(f.getString("id"))||!names.add(f.getString("id"))||f.getString("name").length()>60||!f.getString("type").matches("text|number|date|checkbox|select|progress|rating")||(f.has("options")&&f.getJSONArray("options").length()>20))throw new IllegalArgumentException("Invalid fields");}
                if ("photos".equals(mode)) {
                    if (!photoFilter.equals(p.optString("filter",""))) throw new IllegalArgumentException("Filter mismatch");
                    JSONArray albums=p.optJSONArray("albums");
                    if (albums!=null) {
                        if(albums.length()>100)throw new IllegalArgumentException("Too many albums");
                        for(int n=0;n<albums.length();n++){
                            JSONObject group=albums.getJSONObject(n);
                            if(!WorkbenchTaskWritePolicy.revision(group.getString("key")) ||
                                !WorkbenchContentPolicy.text(group.getString("name"),120,true) || group.getInt("count")<1)
                                throw new IllegalArgumentException("Album mismatch");
                        }
                    }
                }
                snapshot=p;account=p.getJSONObject("user").getString("email");String help="photos".equals(mode)?"点照片查看、收藏或整理。这里不显示私密照片。":
                    "tables".equals(mode)?"点表格查看内容。含复杂字段的表格可在网页版编辑。":
                    trash?"这里只显示在手机表格中删除的行。":"点一行查看详情。网页有改动时会提示你先刷新。";
                tell(p.optBoolean("truncated")?"已到显示上限，其他内容请在网页版查看。":help);render();
            }catch(Exception ignored){snapshot=null;account="";tell("账号或内容格式校验未通过，请重新连接。");render();}
        });
    }
    private void tell(String value){if(state!=null)state.setText(value);}
    private void selectAlbum(){
        if(!allowed()||busy||snapshot==null)return;
        JSONArray albums=snapshot.optJSONArray("albums");
        if(albums==null)return;
        List<String> labels=new ArrayList<>(),keys=new ArrayList<>();
        labels.add("全部照片");keys.add("");
        labels.add("我的收藏");keys.add("favorite");
        labels.add("未分组");keys.add("unfiled");
        for(int i=0;i<albums.length();i++){
            JSONObject group=albums.optJSONObject(i);
            labels.add(group.optString("name")+"  ·  "+group.optInt("count")+" 张");
            keys.add(group.optString("key"));
        }
        confirmation=new AlertDialog.Builder(activity)
            .setTitle(snapshot.optBoolean("moreAlbums")?"筛选照片 · 列出前 100 个分组":"筛选照片")
            .setSingleChoiceItems(labels.toArray(new String[0]),keys.indexOf(photoFilter),(d,index)->{
                d.dismiss();
                if(!allowed()||busy)return;
                photoFilter=keys.get(index);
                photoFilterLabel=index<3?labels.get(index):albums.optJSONObject(index-3).optString("name");
                page=0;load();
            }).setNegativeButton("取消",null).create();
        confirmation.show();
    }
    private void render(){
        if(results==null||closed)return;results.removeAllViews();renderPending();
        heading.setText(caption());
        bin.setVisibility("rows".equals(mode)?View.VISIBLE:View.GONE);bin.setEnabled(!busy);
        bin.setText(trash?"返回表格":"查看回收站");
        create.setVisibility(trash?View.GONE:View.VISIBLE);
        create.setText("photos".equals(mode)?"选图或拍照上传":"tables".equals(mode)?"创建基础表格":"新增一行");
        create.setEnabled(writable()&&(!"rows".equals(mode)||(!trash&&snapshot.optJSONObject("table").optBoolean("editable"))));
        previous.setEnabled(!busy&&page>0);next.setEnabled(!busy&&snapshot!=null&&!snapshot.isNull("nextPage"));
        boolean paged=page>0||next.isEnabled();
        previous.setVisibility(paged?View.VISIBLE:View.GONE);
        next.setVisibility(paged?View.VISIBLE:View.GONE);
        if(snapshot==null){
            if(!busy&&!photoFilter.isEmpty()){
                Button all=NativeUi.button(activity,"返回全部照片",false);
                all.setOnClickListener(v->{photoFilter="";photoFilterLabel="全部照片";page=0;load();});results.addView(all);
            }
            return;
        }
        if("photos".equals(mode)&&snapshot.optJSONArray("albums")!=null){
            Button filter=NativeUi.button(activity,"筛选 · "+photoFilterLabel,false);
            filter.setOnClickListener(v->selectAlbum());results.addView(filter);
        }
        if("rows".equals(mode))results.addView(label(snapshot.optJSONObject("table").optString("title"),20,true));
        results.addView(label("共 "+snapshot.optInt("total")+" 项"+(paged?" · 第 "+(page+1)+" 页":""),13,true));
        if("rows".equals(mode)&&!trash){Button rename=NativeUi.button(activity,"修改表格名称与说明",false);rename.setEnabled(writable());rename.setOnClickListener(v->tableForm(snapshot.optJSONObject("table")));results.addView(rename);}
        JSONArray items=snapshot.optJSONArray("items");
        if(items.length()==0)results.addView(label(trash?"回收站里还没有删除的行。":"rows".equals(mode)?"这张表里还没有数据。":"photos".equals(mode)?(!photoFilter.isEmpty()?"当前筛选下没有照片，请切换分组或选择全部照片。":"还没有照片，选一张喜欢的照片开始记录吧。"):"还没有表格，可以先创建一张。",15,false));
        for(int i=0;i<items.length();i++){
            JSONObject item=items.optJSONObject(i);LinearLayout row=NativeUi.column(activity);row.setPadding(dp(16),dp(14),dp(16),dp(14));
            row.setBackground(NativeUi.touch(activity,android.graphics.Color.WHITE,16,NativeUi.BORDER));
            LinearLayout.LayoutParams params=new LinearLayout.LayoutParams(-1,-2);params.setMargins(0,dp(10),0,0);results.addView(row,params);
            row.addView(label(item.optString("title"),18,true));
            if("photos".equals(mode))row.addView(label((item.optBoolean("favorite")?"已收藏  ":"")+(item.optString("album").isEmpty()?"未分组":item.optString("album"))+"\n"+item.optString("caption"),13,false));
            else if("tables".equals(mode))row.addView(label(item.optString("description")+(item.optBoolean("editable")?"":"\n含复杂字段：手机只读"),13,false));
            else{JSONArray display=item.optJSONArray("display");if(display!=null)for(int k=0;k<Math.min(display.length(),4);k++){JSONObject d=display.optJSONObject(k);row.addView(label(d.optString("name")+"："+d.optString("value"),13,false));}}
            row.setFocusable(true);row.setClickable(true);row.setContentDescription(item.optString("title")+"，点击查看");
            row.setOnClickListener(v->{if(!allowed()||busy)return;if("photos".equals(mode))viewPhoto(item);else if("tables".equals(mode)){tableId=item.optString("id");mode="rows";page=0;trash=false;load();}else rowDetails(item);});
        }
    }
    private EditText input(String hint,String value,int max,boolean single){
        EditText t=new EditText(activity);NativeUi.styleInput(t);t.setHint(hint);t.setText(value);t.setSingleLine(single);t.setFilters(new InputFilter[]{new InputFilter.LengthFilter(max)});return t;
    }
    private void tableForm(JSONObject table){
        if(!writable())return;LinearLayout form=NativeUi.column(activity);form.setPadding(dp(20),dp(8),dp(20),dp(20));
        EditText name=input("表格名称",table==null?"":table.optString("title"),100,true),note=input("说明",table==null?"":table.optString("description"),500,false);
        EditText fields=input("每行一个：名称:文字\n可用：文字、数字、日期、勾选、进度、评分","名称:文字\n内容:文字\n日期:日期\n完成:勾选",1200,false);
        form.addView(name);form.addView(note);if(table==null){form.addView(label("1至12列；现有表格结构不在手机上改写。",13,false));form.addView(fields);}
        ScrollView scroll=new ScrollView(activity);scroll.addView(form);
        editor=new AlertDialog.Builder(activity).setTitle(table==null?"创建基础表格":"修改名称与说明").setView(scroll).setNegativeButton("返回",null).setPositiveButton("核对保存",null).create();
        editor.setOnShowListener(d->editor.getButton(-1).setOnClickListener(v->{if(!writable())return;try{
            String title=name.getText().toString().trim();if(!WorkbenchContentPolicy.text(title,100,true)||!WorkbenchContentPolicy.text(note.getText().toString(),500,false)){name.setError("名称或说明为空、过长或含无效字符");return;}
            JSONObject p=new JSONObject().put("name",title).put("description",note.getText().toString());
            if(table==null){JSONArray defs=new JSONArray();for(String line:fields.getText().toString().split("\\r?\\n")){if(line.trim().isEmpty())continue;String[] parts=line.trim().split("[:：]",2);String type=parts.length==1?"文字":parts[1].trim();String actual="文字".equals(type)?"text":"数字".equals(type)?"number":"日期".equals(type)?"date":"勾选".equals(type)?"checkbox":"进度".equals(type)?"progress":"评分".equals(type)?"rating":"";if(actual.isEmpty()||!WorkbenchContentPolicy.text(parts[0].trim(),60,true))throw new IllegalArgumentException("字段名称或类型不支持");defs.put(new JSONObject().put("id","f_"+UUID.randomUUID().toString().replace("-","")).put("name",parts[0].trim()).put("type",actual));}
                if(defs.length()<1||defs.length()>12)throw new IllegalArgumentException("请设置1至12列");p.put("fields",defs);
            }else p.put("id",table.getString("id")).put("expectedRevision",table.getString("revision"));
            confirm(table==null?"table.create":"table.update",p,"表格："+title+"\n"+note.getText()+"\n只保存名称、说明或新表格，不改已有字段。",null);
        }catch(Exception error){name.setError(error.getMessage()==null?"请检查填写内容":error.getMessage());}}));editor.show();
    }
    private void rowDetails(JSONObject item){
        StringBuilder summary=new StringBuilder();JSONArray d=item.optJSONArray("display");if(d!=null)for(int i=0;i<d.length();i++)summary.append(d.optJSONObject(i).optString("name")).append("：").append(d.optJSONObject(i).optString("value")).append("\n");
        AlertDialog.Builder builder=new AlertDialog.Builder(activity).setTitle(trash?"回收记录":"数据行").setMessage(summary)
            .setPositiveButton("返回",null);
        if(writable()&&item.optBoolean("editable")){
            builder.setNeutralButton(trash?"恢复此行":"编辑此行",(dialog,w)->{
                if(trash)rowOperation("row.restore",item);else rowForm(item);
            });
            if(!trash)builder.setNegativeButton("移到回收站",(dialog,w)->rowOperation("row.delete",item));
        }
        confirmation=builder.create();confirmation.show();
    }
    private JSONObject rowPayload(JSONObject item)throws Exception{
        JSONObject table=snapshot.getJSONObject("table");JSONObject p=new JSONObject().put("tableId",tableId).put("tableRevision",table.getString("revision"));
        if(item!=null)p.put("id",item.getString("id")).put("expectedRevision",item.getString("revision"));return p;
    }
    private void rowOperation(String action,JSONObject item){
        if(!writable())return;try{confirm(action,rowPayload(item),"row.delete".equals(action)?"把这一行移到本模块回收站。关联引用可能需要人工核对；可从本模块恢复，但不能替代全站备份。":"恢复原行；如果字段结构或编号发生冲突，将停止而不是覆盖。",null);}catch(Exception ignored){tell("未能准备操作。");}
    }
    private void rowForm(JSONObject item){
        if(!writable()||trash)return;try{
            JSONArray fields=snapshot.getJSONArray("fields");JSONObject initial=item==null?new JSONObject():item.getJSONObject("values");
            LinearLayout form=NativeUi.column(activity);form.setPadding(dp(20),dp(8),dp(20),dp(20));TextView error=label("",13,true);form.addView(error);
            Map<String,Value> readers=new LinkedHashMap<>();
            for(int i=0;i<fields.length();i++){JSONObject f=fields.getJSONObject(i);String key=f.getString("id"),type=f.getString("type");if(!"checkbox".equals(type))form.addView(label(f.getString("name"),13,true));
                if("checkbox".equals(type)){CheckBox c=new CheckBox(activity);c.setText(f.getString("name"));c.setChecked(initial.optBoolean(key));form.addView(c);readers.put(key,c::isChecked);}
                else if("select".equals(type)){List<String> options=new ArrayList<>();options.add("");JSONArray choices=f.getJSONArray("options");for(int n=0;n<choices.length();n++)options.add(choices.getString(n));Spinner select=new Spinner(activity);select.setAdapter(new ArrayAdapter<>(activity,android.R.layout.simple_spinner_dropdown_item,options));select.setSelection(Math.max(0,options.indexOf(initial.optString(key))));form.addView(select);readers.put(key,()->select.getSelectedItem().toString());}
                else if("date".equals(type)){final String[] value={initial.optString(key)};Button choose=NativeUi.button(activity,value[0].isEmpty()?"选择日期":value[0],false);choose.setOnClickListener(v->{Calendar now=Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai"));DatePickerDialog p=new DatePickerDialog(activity,(view,y,m,d)->{if(y>=2000&&y<=2100){value[0]=String.format(Locale.US,"%04d-%02d-%02d",y,m+1,d);choose.setText(value[0]);}},now.get(Calendar.YEAR),now.get(Calendar.MONTH),now.get(Calendar.DAY_OF_MONTH));picker=p;p.show();});form.addView(choose);Button clear=NativeUi.button(activity,"清除日期",false);clear.setOnClickListener(v->{value[0]="";choose.setText("未设置日期");});form.addView(clear);readers.put(key,()->value[0]);}
                else {String value=initial.has(key)?String.valueOf(initial.get(key)):"rating".equals(type)?"1":"text".equals(type)?"":"0";EditText t=input(f.getString("name"),value,500,"text".equals(type)?false:true);if(!"text".equals(type))t.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL|InputType.TYPE_NUMBER_FLAG_SIGNED);form.addView(t);
                    readers.put(key,()->{String raw=t.getText().toString();if("text".equals(type)){if(!WorkbenchContentPolicy.text(raw,500,false))throw new IllegalArgumentException("文字含无效字符");return raw;}double n=Double.parseDouble(raw);if((Double.isNaN(n)||Double.isInfinite(n))||Math.abs(n)>1e12||("progress".equals(type)&&(n<0||n>100||n!=Math.rint(n)))||("rating".equals(type)&&(n<1||n>5||n!=Math.rint(n))))throw new IllegalArgumentException("数字超出字段范围");return n;});}
            }
            ScrollView scroll=new ScrollView(activity);scroll.addView(form);editor=new AlertDialog.Builder(activity).setTitle(item==null?"新增数据行":"编辑整行").setView(scroll).setNegativeButton("返回",null).setPositiveButton("核对保存",null).create();
            editor.setOnShowListener(d->editor.getButton(-1).setOnClickListener(v->{
                if(!writable())return;
                try{
                    JSONObject values=new JSONObject();StringBuilder summary=new StringBuilder();
                    for(int i=0;i<fields.length();i++){
                        JSONObject field=fields.getJSONObject(i);String key=field.getString("id");
                        Object raw=readers.get(key).get();values.put(key,raw);
                        String value=raw instanceof Boolean?((boolean)raw?"是":"否"):String.valueOf(raw);
                        summary.append(field.getString("name")).append("：").append(value.isEmpty()?"未填写":value).append("\n");
                    }
                    JSONObject p=rowPayload(item).put("values",values);
                    confirm(item==null?"row.create":"row.update",p,summary+"\n字段或原行有变化时不会覆盖。",null);
                }catch(Exception ex){
                    error.setText(ex instanceof NumberFormatException?"请在数字列填写有效数字。":"请检查每列内容和数字范围。");
                    scroll.smoothScrollTo(0,0);
                }
            }));editor.show();
        }catch(Exception ignored){tell("这行或字段暂不支持手机编辑，请重新读取。");}
    }
    private String isoNow(){SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.US);f.setTimeZone(TimeZone.getTimeZone("UTC"));return f.format(new java.util.Date());}
    private void choosePhoto(){
        if(!writable())return;confirmation=new AlertDialog.Builder(activity).setTitle("准备一张照片").setMessage("只读取你选择的图片，生成最长边1280像素、不超过512KB的JPEG副本，移除原始EXIF；原照片不变。确认上传后会创建一条普通照片记录，不进入私密空间，不调用AI。")
            .setNegativeButton("返回",null).setNeutralButton("拍照",(d,w)->pick(true)).setPositiveButton("选择图片",(d,w)->pick(false)).create();confirmation.show();
    }
    private void pick(boolean camera){
        if(!writable())return;host.pickPhoto(camera,(photo,error)->{
            if(closed||!allowed()){
                if(photo!=null&&photo.preview!=null)photo.preview.recycle();
                if(!closed)tell("连接已变化。照片没有上传，请重新同步后再试。");
                return;
            }
            if(photo==null){tell(error==null?"已取消选图，没有上传。":error);return;}selected=photo;
            LinearLayout form=NativeUi.column(activity);form.setPadding(dp(20),dp(8),dp(20),dp(20));
            ImageView preview=new ImageView(activity);selectedPreview=preview;preview.setAdjustViewBounds(true);preview.setMaxHeight(dp(260));preview.setImageBitmap(photo.preview);preview.setContentDescription("待上传的优化照片副本");form.addView(preview);
            EditText title=input("照片记录标题","一张日常照片",200,true),caption=input("说明（可不填）","",1200,false),album=input("相册分组（可不填）","",120,true);form.addView(title);form.addView(caption);form.addView(album);form.addView(label("会同时新增一条普通生活记录。画面本身仍可能含隐私，请先核对。",13,false));
            ScrollView scroll=new ScrollView(activity);scroll.addView(form);editor=new AlertDialog.Builder(activity).setTitle("核对照片与说明").setView(scroll).setNegativeButton("取消",null).setPositiveButton("确认上传",null).create();
            editor.setOnDismissListener(d->releaseSelected());editor.setOnShowListener(d->editor.getButton(-1).setOnClickListener(v->{if(!writable()||selected==null)return;if(!WorkbenchContentPolicy.text(title.getText().toString().trim(),200,true)||!WorkbenchContentPolicy.text(caption.getText().toString(),1200,false)||!WorkbenchContentPolicy.text(album.getText().toString(),120,false)){title.setError("请核对标题和说明，不能含无效字符");return;}try{
                JSONObject payload=new JSONObject().put("title",title.getText().toString().trim()).put("caption",caption.getText().toString()).put("album",album.getText().toString()).put("happenedAt",isoNow()).put("sha256",WorkbenchContentPolicy.sha(selected.jpeg));
                if(submit("photo.create",payload,selected))editor.dismiss();
            }catch(Exception ignored){tell("未能准备照片上传。");}}));editor.show();
        });
    }
    private void confirm(String action,JSONObject payload,String summary,NativeNutritionPhotoPicker.Photo photo){
        confirmation=new AlertDialog.Builder(activity).setTitle("确认操作？").setMessage(summary).setNegativeButton("返回修改",null).setPositiveButton("确认",(d,w)->{if(submit(action,payload,photo)&&editor!=null)editor.dismiss();}).create();confirmation.show();
    }
    private boolean submit(String action,JSONObject payload,NativeNutritionPhotoPicker.Photo photo){
        if(!writable())return false;try{JSONObject original=new JSONObject().put("requestId",UUID.randomUUID().toString()).put("action",action).put("payload",payload).put("expectedAccount",account);
            if(!store.save(original,photo)){tell("原提交未能安全保存在本机，本次没有发送。");render();return false;}send(original,action);return true;
        }catch(Exception ignored){tell("提交未能准备，本次没有发送。");return false;}
    }
    private void renderPending(){
        if(pending==null)return;pending.removeAllViews();if(!store.hasPending())return;
        pending.addView(label("上次内容提交待核对",16,true));pending.addView(label(lastOutcome.isEmpty()?"不会自动重发。上传副本会保留到你核对完成。请勿卸载或清空数据。":lastOutcome,13,false));
        JSONObject original=store.read();if(original==null||!scope.equals(WorkbenchOperationPolicy.scope(origin,original.optString("expectedAccount")))){pending.addView(label("本机提交校验失败，已暂停写入，请保留应用数据。",13,true));return;}
        for(String action:new String[]{"content.status",original.optString("action"),"content.discard"}){String title="content.status".equals(action)?"核对原提交":"content.discard".equals(action)?"放弃原提交":"重试同一提交";Button b=NativeUi.button(activity,title,false);b.setEnabled(allowed()&&!busy&&!host.writesBlocked());b.setOnClickListener(v->{if("content.status".equals(action)){send(original,action);return;}confirmation=new AlertDialog.Builder(activity).setTitle(title).setMessage("content.discard".equals(action)?"阻止未完成的原提交继续保存；若已经保存，只返回回执，不撤销或删除云端内容。":"使用原编号、原内容和原照片副本重试，不另建一笔。").setNegativeButton("返回",null).setPositiveButton("确认",(d,w)->send(original,action)).create();confirmation.show();});pending.addView(b);}
    }
    private void send(JSONObject original,String action){
        if(!allowed()||busy||host.writesBlocked()||!store.hasPending()||!scope.equals(WorkbenchOperationPolicy.scope(origin,original.optString("expectedAccount"))))return;
        try{JSONObject command=new JSONObject(original.toString());boolean control="content.status".equals(action)||"content.discard".equals(action);
            if(control)command.put("action",action).put("payload",new JSONObject().put("action",original.getString("action")).put("payload",original.getJSONObject("payload")));
            NativeNutritionPhotoPicker.Photo photo=!control&&"photo.create".equals(action)?store.photo():null;
            if(!control&&"photo.create".equals(action)&&photo==null){lastOutcome="待上传副本缺失或校验失败。请先核对结果，必要时放弃原提交；不会上传另一张图代替。";render();return;}
            busy=true;refresh.setEnabled(false);render();final int ticket=++generation;
            MobileApiBridge.Callback callback=envelope->{
                if(closed||ticket!=generation)return;busy=false;refresh.setEnabled(true);if(!allowed()){close();return;}if(auth(envelope))return;
                if(!WorkbenchContentPolicy.response(envelope.optInt("status"),envelope.optString("type"),envelope.optString("url"),origin,"/api/mobile-content-actions")){lastOutcome=envelope.optInt("status")==409?"内容或字段已变化，没有覆盖新内容。请核对或放弃原提交。":"没有收到确定结果，原提交仍保留。请核对或手动重试。";render();return;}
                try{JSONObject p=new JSONObject(envelope.getString("body"));String state=p.getString("state");
                    if(p.getInt("schemaVersion")!=1||!p.getString("requestId").equals(original.getString("requestId"))||!scope.equals(WorkbenchOperationPolicy.scope(origin,p.getJSONObject("user").getString("email")))||
                        !WorkbenchContentPolicy.receipt(p.getString("requestId"),p.getString("operation"),original.getString("action"),p.getString("id"),original.getJSONObject("payload").optString("id"),state,"content.status".equals(action)))throw new IllegalArgumentException("Receipt mismatch");
                    if("not-confirmed".equals(state)){lastOutcome="暂未查到回执，不代表一定失败。可核对后重试原提交，或明确放弃。";render();return;}
                    if(!store.clear(original.getString("requestId"))){lastOutcome="已取得回执，但本机清理失败。请再核对原提交，不要卸载。";render();return;}
                    lastOutcome="";
                    boolean saved="applied".equals(state);
                    if(saved){
                        if("photo.create".equals(original.optString("action"))&&"photos".equals(mode)){
                            photoFilter="";photoFilterLabel="全部照片";page=0;
                        }
                        if("table.create".equals(original.optString("action"))&&"tables".equals(mode))page=0;
                        if("row.create".equals(original.optString("action"))&&"rows".equals(mode))page=0;
                        host.onSaved();
                    }
                    android.widget.Toast.makeText(activity,saved?"已保存到工作台":"原提交已放弃",android.widget.Toast.LENGTH_SHORT).show();
                    load();
                }catch(Exception ignored){lastOutcome="回执或账号校验失败，原提交仍保留。";render();}
            };
            if(photo!=null)bridge.requestContentPhoto(command,photo,callback);else bridge.request("/api/mobile-content-actions",command,callback);
        }catch(Exception ignored){busy=false;refresh.setEnabled(true);lastOutcome="结果尚不确定，请核对原提交。";render();}
    }
    private void editPhoto(JSONObject item){
        if(!writable()||!item.optBoolean("canEdit")){tell("请先核对之前的提交，再整理照片。");return;}
        LinearLayout body=NativeUi.column(activity);body.setPadding(dp(20),dp(8),dp(20),dp(12));
        EditText caption=input("照片说明",item.optString("caption"),1200,false);
        EditText album=input("相册分组",item.optString("album"),120,true);
        android.widget.CheckBox favorite=new android.widget.CheckBox(activity);
        favorite.setText("收藏这张照片");favorite.setChecked(item.optBoolean("favorite"));
        body.addView(caption);body.addView(album);body.addView(favorite);
        body.addView(label("只更新照片说明、分组与收藏，生活记录正文保持原样。",14,false));
        ScrollView scroll=new ScrollView(activity);scroll.addView(body);
        editor=new AlertDialog.Builder(activity).setTitle("整理照片").setView(scroll).setNegativeButton("取消",null).setPositiveButton("保存修改",null).create();
        editor.setOnShowListener(d->editor.getButton(-1).setOnClickListener(v->{
            try{
                JSONObject p=new JSONObject().put("id",item.getString("id")).put("expectedRevision",item.getString("revision"))
                  .put("album",album.getText().toString()).put("caption",caption.getText().toString()).put("favorite",favorite.isChecked());
                if(submit("photo.edit",p,null))editor.dismiss();
            }catch(Exception e){caption.setError("照片状态已变化，请刷新后再试。");}
        }));editor.show();
    }
    private void viewPhoto(JSONObject item){
        if(busy||!allowed())return;int size=item.optInt("size");if(size<1||size>WorkbenchContentPolicy.LIMIT){tell("这张图片超出手机读取范围，请在网页版查看。");return;}
        TextView progress=label("正在读取照片…",14,false);ImageView picture=new ImageView(activity);activeImage=picture;picture.setAdjustViewBounds(true);picture.setContentDescription(item.optString("title"));
        LinearLayout view=NativeUi.column(activity);view.addView(progress);view.addView(picture);ScrollView scroll=new ScrollView(activity);scroll.addView(view);
        busy=true;refresh.setEnabled(false);render();final int ticket=++generation;
        AlertDialog.Builder builder=new AlertDialog.Builder(activity).setTitle(item.optString("title")).setView(scroll).setPositiveButton("关闭",null);
        boolean[] editAfterClose={false};
        if(item.optBoolean("canEdit"))builder.setNeutralButton("整理照片",(d,w)->editAfterClose[0]=true);
        imageDialog=builder.create();
        imageDialog.setOnDismissListener(d->{
            releaseImage();
            if(ticket!=generation||closed)return;
            generation++;busy=false;refresh.setEnabled(true);render();
            if(editAfterClose[0])editPhoto(item);
        });
        imageDialog.show();readImage(item,0,"first",new ByteArrayOutputStream(),ticket,progress,picture);
    }
    private void readImage(JSONObject item,int offset,String tag,ByteArrayOutputStream bytes,int ticket,TextView progress,ImageView picture){
        if(closed||ticket!=generation||!allowed())return;
        final String path="/api/mobile-content-image?id="+item.optString("id")+"&revision="+item.optString("revision")+"&offset="+offset+"&tag="+tag;
        bridge.request(path,null,envelope->{
            if(closed||ticket!=generation)return;if(!allowed()){close();return;}if(auth(envelope))return;
            try{if(!WorkbenchContentPolicy.response(envelope.optInt("status"),envelope.optString("type"),envelope.optString("url"),origin,path))throw new IllegalArgumentException("Image response");
                JSONObject p=new JSONObject(envelope.getString("body"));int total=p.getInt("total"),nextOffset=p.getInt("next");String currentTag=p.getString("tag");
                if(p.getInt("schemaVersion")!=1||!scope.equals(WorkbenchOperationPolicy.scope(origin,p.getJSONObject("user").getString("email")))||!item.getString("id").equals(p.getString("id"))||!item.getString("revision").equals(p.getString("revision"))||offset!=p.getInt("offset")||
                    total!=item.getInt("size")||total<1||total>WorkbenchContentPolicy.LIMIT||!WorkbenchTaskWritePolicy.revision(currentTag)||(!"first".equals(tag)&&!tag.equals(currentTag))||nextOffset!=Math.min(total,offset+WorkbenchContentPolicy.CHUNK)||!item.getString("type").equals(p.getString("type")))throw new IllegalArgumentException("Image identity");
                byte[] chunk=Base64.decode(p.getString("data"),Base64.NO_WRAP);if(chunk.length!=nextOffset-offset)throw new IllegalArgumentException("Image chunk");bytes.write(chunk);progress.setText(progress.getContext().getString(R.string.reading_image_bytes, nextOffset, total));
                if(nextOffset<total){readImage(item,nextOffset,currentTag,bytes,ticket,progress,picture);return;}
                byte[] all=bytes.toByteArray();String expected=item.optString("sha256");if(!expected.isEmpty()&&!expected.equals(WorkbenchContentPolicy.sha(all)))throw new IllegalArgumentException("Image digest");
                worker.submit(()->{Bitmap decoded=null;try{BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;BitmapFactory.decodeByteArray(all,0,all.length,options);options.inSampleSize=WorkbenchNutritionPhotoPolicy.sampleSize(options.outWidth,options.outHeight);options.inJustDecodeBounds=false;decoded=BitmapFactory.decodeByteArray(all,0,all.length,options);}catch(Exception|OutOfMemoryError ignored){}
                    final Bitmap ready=decoded;activity.runOnUiThread(()->{if(closed||ticket!=generation||!allowed()){if(ready!=null)ready.recycle();return;}if(ready==null){progress.setText("图片无法在此设备解码，请在网页版查看。");return;}image=ready;picture.setImageBitmap(ready);progress.setText("照片已读取，不保存离线副本。");});});
            }catch(Exception ignored){progress.setText("照片读取中断或版本变化，未显示不完整图片。请关闭后重新读取。");}
        });
    }
    private void releaseSelected(){if(selectedPreview!=null){selectedPreview.setImageDrawable(null);selectedPreview=null;}if(selected!=null&&selected.preview!=null&&!selected.preview.isRecycled())selected.preview.recycle();selected=null;}
    private void releaseImage(){if(activeImage!=null){activeImage.setImageDrawable(null);activeImage=null;}if(image!=null&&!image.isRecycled())image.recycle();image=null;}
    void close(){
        if(closed)return;closed=true;generation++;snapshot=null;account="";releaseSelected();
        if(picker!=null)picker.dismiss();if(editor!=null)editor.dismiss();if(confirmation!=null)confirmation.dismiss();if(imageDialog!=null)imageDialog.dismiss();
        releaseImage();worker.shutdownNow();if(dialog!=null&&dialog.isShowing())dialog.dismiss();host.onClosed();
    }
}
