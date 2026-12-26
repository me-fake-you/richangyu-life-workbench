package com.richangyu.lifeworkbench;

import android.app.AlertDialog;
import android.app.DatePickerDialog;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.InputFilter;
import android.text.InputType;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.text.SimpleDateFormat;
import java.util.*;

/** Native, paginated actions. Sensitive values never go in a URL, diagnostic log or activity state. */
final class NativeDeskSheet {
    interface Host {
        boolean active();
        boolean blocked();
        void saved();
        void photo(NativeNutritionPhotoPicker.Callback callback);
        void login();
        void closed();
    }
    private interface Result {void done(JSONObject value)throws Exception;}
    private interface ItemValue {Object get()throws Exception;}
    private interface Fill {void apply(Form form)throws Exception;}
    private interface Submit {void run(Form form)throws Exception;}
    private static final int GREEN=NativeUi.FOREST, INK=NativeUi.INK, MUTED=NativeUi.MUTED;
    private static final int DANGER=0xFF9C3D28;
    private final AppCompatActivity a;
    private final MobileApiBridge bridge;
    private final NativeBackupTransfer transfer;
    private final String origin,email,scope,area;
    private final Host host;
    private final NativeSecureQueue queue;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private Dialog dialog,overlay,confirm;
    private TextView notice,title;
    private LinearLayout body,tabs,queueView;
    private ScrollView scroll;
    private String section,grant="",query="",outcome="",backupResult="";
    private int page,epoch;
    private boolean closed,busy,trash,revealed;
    private JSONObject data;

    NativeDeskSheet(AppCompatActivity activity,MobileApiBridge api,NativeBackupTransfer files,String base,String user,String workspace,String module,Host listener){
        a=activity;bridge=api;transfer=files;origin=base;email=user;scope=workspace;area=module;host=listener;
        queue=new NativeSecureQueue(a,scope,"vault".equals(module));
        section=sections()[0];
    }
    private String[] sections(){
        switch(area){
            case "intelligence":return new String[]{"news","papers","jobs","hidden"};
            case "organize":return new String[]{"relations","goalTools","inbox"};
            case "ledgerTools":return new String[]{"ledger","rules","receipts"};
            case "history":return new String[]{"summaries","stories"};
            case "vault":return new String[]{"vault"};
            default:return new String[]{"backup"};
        }
    }
    private String caption(String value){
        switch(value){
            case "news":return "资讯";
            case "hidden":return "已隐藏";
            case "papers":return "论文";
            case "jobs":return "岗位";
            case "relations":return "任务关联";
            case "goalTools":return "目标";
            case "inbox":return "收件箱";
            case "ledger":return "账目";
            case "rules":return "周期收支";
            case "receipts":return "票据";
            case "summaries":return "长期回顾";
            case "stories":return "照片故事";
            case "intelligence":return "情报与资讯";
            case "ledgerTools":return "进阶账本";
            case "organize":return "任务与目标";
            case "history":return "回顾与故事";
            case "vault":return "私密空间";
            default:return "备份与恢复";
        }
    }
    private int dp(int v){return NativeUi.dp(a,v);}
    private boolean active(){return !closed && host.active() && scope.equals(WorkbenchOperationPolicy.scope(origin,email));}
    private static JSONObject obj(Object... pairs){
        try{JSONObject r=new JSONObject();for(int i=0;i<pairs.length;i+=2)r.put((String)pairs[i],pairs[i+1]);return r;}
        catch(Exception e){throw new IllegalArgumentException("字段无效");}
    }
    private String today(int offset){
        Calendar c=Calendar.getInstance(TimeZone.getTimeZone("Asia/Shanghai"));c.add(Calendar.DATE,offset);
        SimpleDateFormat f=new SimpleDateFormat("yyyy-MM-dd",Locale.US);f.setTimeZone(c.getTimeZone());return f.format(c.getTime());
    }
    private TextView label(LinearLayout into,String text,int size,int color,boolean bold){
        TextView v=NativeUi.label(a,text,size,color,bold);
        v.setPadding(0,dp(5),0,dp(5));if(into!=null)into.addView(v);
        return v;
    }
    private Button button(LinearLayout into,String name,boolean primary,Runnable action){
        Button b=NativeUi.button(a,name,primary);
        b.setOnClickListener(v->{if(active()&&!busy)action.run();});
        if(into.getOrientation()==LinearLayout.HORIZONTAL){
            LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(0,-2,1);
            lp.setMargins(dp(3),dp(3),dp(3),dp(3));b.setPadding(dp(5),dp(10),dp(5),dp(10));into.addView(b,lp);
        }else into.addView(b);
        return b;
    }
    private LinearLayout row(LinearLayout into){
        LinearLayout x=new LinearLayout(a);x.setGravity(Gravity.CENTER_VERTICAL);into.addView(x,new LinearLayout.LayoutParams(-1,-2));return x;
    }
    private LinearLayout card(LinearLayout parent,int fill){
        LinearLayout panel=NativeUi.column(a);panel.setPadding(dp(16),dp(12),dp(16),dp(12));
        panel.setBackground(NativeUi.touch(a,fill,16,Color.TRANSPARENT));
        LinearLayout.LayoutParams lp=new LinearLayout.LayoutParams(-1,-2);lp.setMargins(0,dp(6),0,dp(6));parent.addView(panel,lp);return panel;
    }
    private void secure(Window w){
        if(w!=null)w.addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }
    private void notifyUser(String text,boolean error){
        notice.setTextColor(error?DANGER:GREEN);notice.setText(text);
        notice.setVisibility(text.isEmpty()?View.GONE:View.VISIBLE);
    }
    void show(){
        if(!active()){close();return;}
        dialog=new Dialog(a,android.R.style.Theme_Material_Light_NoActionBar);
        LinearLayout shell=NativeUi.column(a);shell.setBackgroundColor(NativeUi.PAPER);
        LinearLayout bar=row(shell);bar.setPadding(dp(12),dp(5),dp(12),dp(3));
        button(bar,"返回",false,this::close);
        title=label(null,caption(area),20,INK,true);title.setGravity(Gravity.CENTER);bar.addView(title,new LinearLayout.LayoutParams(0,-2,2.6f));
        button(bar,"vault".equals(area)?"锁定":"刷新",false,()->{if("vault".equals(area))lock();else load();});
        tabs=row(shell);tabs.setPadding(dp(12),0,dp(12),0);
        scroll=new ScrollView(a);scroll.setFillViewport(true);
        LinearLayout list=NativeUi.column(a);list.setPadding(dp(18),dp(8),dp(18),dp(20));scroll.addView(list);
        queueView=NativeUi.column(a);list.addView(queueView);
        body=NativeUi.column(a);list.addView(body);shell.addView(scroll,new LinearLayout.LayoutParams(-1,0,1));
        notice=label(shell,"正在读取…",14,GREEN,false);notice.setBackgroundColor(NativeUi.MINT);
        notice.setPadding(dp(18),dp(10),dp(18),dp(10));notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        dialog.setContentView(shell);Window w=dialog.getWindow();secure(w);
        if(w!=null){
            WindowCompat.setDecorFitsSystemWindows(w,false);
            WindowCompat.getInsetsController(w,shell).setAppearanceLightStatusBars(true);
            WindowCompat.getInsetsController(w,shell).setAppearanceLightNavigationBars(true);
        }
        ViewCompat.setOnApplyWindowInsetsListener(shell,(v,i)->{
            Insets p=i.getInsets(WindowInsetsCompat.Type.systemBars()|WindowInsetsCompat.Type.displayCutout()|WindowInsetsCompat.Type.ime());
            v.setPadding(p.left,p.top,p.right,p.bottom);return i;
        });
        dialog.setOnDismissListener(v->close());dialog.show();ViewCompat.requestApplyInsets(shell);
        load();
    }
    private void dismissOverlay(){
        if(confirm!=null){confirm.dismiss();confirm=null;}
        if(overlay!=null){overlay.dismiss();overlay=null;}
    }
    void close(){
        if(closed)return;
        closed=true;epoch++;handler.removeCallbacksAndMessages(null);grant="";data=null;
        dismissOverlay();
        if(transfer.active())transfer.detach();
        if(body!=null)body.removeAllViews();
        if(dialog!=null&&dialog.isShowing())dialog.dismiss();
        host.closed();
    }
    void background(){
        if("vault".equals(area))close();
        if("ledgerTools".equals(area)&&!pickingReceipt&&!transfer.active()){dismissOverlay();revealed=false;data=null;epoch++;busy=false;load();}
    }
    private void lock(){
        dismissOverlay();handler.removeCallbacksAndMessages(null);grant="";trash=false;page=0;data=null;epoch++;busy=false;load();
    }
    private void call(String op,JSONObject params,Result callback) {
        if(!active()||busy)return;
        busy=true;final int ticket=++epoch;
        notifyUser(op.equals("command")?"正在核对提交…":op.equals("review.preview")?"正在整理回顾…":"正在读取…",false);
        JSONObject req=obj("expectedAccount",email,"operation",op,"data",params,"grant",grant);
        bridge.request(WorkbenchDeskPolicy.ENDPOINT,req,envelope->{
            if(closed||ticket!=epoch)return;
            busy=false;if(!active()){close();return;}
            int code=envelope.optInt("status");String type=envelope.optString("type");
            if(code==401||type.contains("text/html")){close();host.login();return;}
            if(code==423){lock();return;}
            try{
                if(!WorkbenchDeskPolicy.response(envelope.optString("url"),origin,type))throw new IllegalArgumentException();
                JSONObject r=new JSONObject(envelope.getString("body"));
                if(code!=200){
                    String message=r.optString("error","未能确认，请刷新后再试。");
                    if(message.length()>200)message="操作未确认，请刷新后重试。";
                    notifyUser(message,true);pending();
                    if(overlay!=null&&overlay.isShowing())Toast.makeText(a,message,Toast.LENGTH_LONG).show();
                    return;
                }
                if(r.getInt("schemaVersion")!=1||!op.equals(r.getString("operation"))||!email.equals(r.getJSONObject("user").getString("email")))throw new IllegalArgumentException();
                notifyUser("",false);callback.done(r.getJSONObject("value"));
            }catch(Exception e){notifyUser("没有取得完整回复，请检查连接。已发送的内容请先核对。",true);pending();}
        });
    }
    private void select(String key){if(busy)return;section=key;query="";page=0;load();}
    private void load(){
        if(!active()||busy)return;
        body.removeAllViews();queueView.removeAllViews();tabs.removeAllViews();data=null;
        scroll.scrollTo(0,0);
        if("ledgerTools".equals(area)&&!revealed){
            notifyUser("",false);
            LinearLayout panel=card(body,NativeUi.MINT);
            label(panel,"账目已隐藏",22,GREEN,true);
            label(panel,"查看收支、退款与报销，管理周期规则和票据。切到后台会重新隐藏。",16,INK,false);
            button(panel,"显示账目",true,()->{revealed=true;load();});return;
        }
        String[] names=sections();
        if(names.length>1)for(String s:names)button(tabs,caption(s),section.equals(s),()->select(s)).setSelected(section.equals(s));
        if("backup".equals(area)){backup();return;}
        if("vault".equals(area)&&grant.isEmpty()){
            call("vault.state",obj(),r->unlock(r.getBoolean("configured")));return;
        }
        pending();
        if(section.equals("vault"))call("vault.page",obj("page",page,"trash",trash),this::render);
        else call("page",obj("section",section,"page",page,"q",query),this::render);
    }
    private void render(JSONObject r)throws Exception {
        JSONArray items=r.getJSONArray("items");
        if(!section.equals(r.getString("section"))||page!=r.getInt("page")||items.length()>15||r.getInt("total")<0)throw new IllegalArgumentException();
        for(int i=0;i<items.length();i++){
            JSONObject item=items.getJSONObject(i);
            if(!WorkbenchContentPolicy.id(item.getString("id"))||!WorkbenchTaskWritePolicy.revision(item.getString("revision")))throw new IllegalArgumentException();
        }
        data=r;body.removeAllViews();pending();
        if("vault".equals(section)){
            LinearLayout tools=row(body);
            button(tools,"新建私密记录",true,()->vaultForm(null));
            button(tools,trash?"返回记录":"回收站",false,()->{trash=!trash;page=0;load();});
        }else{
            LinearLayout actions=row(body);
            if("news".equals(section))button(actions,"添加资讯",true,()->addReading(false));
            if("papers".equals(section))button(actions,"加入论文",true,()->addReading(true));
            if("ledger".equals(section))button(actions,"登记借贷",true,this::borrow);
            if("rules".equals(section))button(actions,"新建规则",true,this::newRule);
            if("summaries".equals(section))button(actions,"生成回顾",true,this::review);
            button(actions,query.isEmpty()?"搜索全部":"清除搜索",false,()->{
                if(!query.isEmpty()){query="";page=0;load();return;}
                form("搜索"+caption(section),"查找",f->f.field("query","关键词","",80,false),f->{query=f.get("query");page=0;dismissOverlay();load();});
            });
        }
        label(body,(query.isEmpty()?"":"“"+query+"”  ")+r.getInt("total")+" 项    第 "+(page+1)+" 页",14,MUTED,false);
        if(r.optBoolean("limitedChoices"))label(body,"关联列表只提供最近 200 项，已有的其他关联不会自动清除。",14,DANGER,false);
        if(r.optBoolean("truncated"))label(body,"已到分页上限，请缩小搜索范围。",14,DANGER,false);
        if(items.length()==0){
            LinearLayout empty=card(body,NativeUi.MINT);
            label(empty,query.isEmpty()?"这里暂时没有内容":"没有匹配项",19,GREEN,true);
            label(empty,emptyText(),15,INK,false);
        }
        for(int i=0;i<items.length();i++){
            JSONObject item=items.getJSONObject(i);
            LinearLayout panel=card(body,Color.WHITE);
            label(panel,item.optString("title","").isEmpty()?"无标题":item.optString("title"),17,INK,true).setMaxLines(3);
            label(panel,item.optString("sub"),14,GREEN,false);
            if(!item.optString("body").isEmpty())label(panel,item.optString("body"),15,MUTED,false).setMaxLines(2);
            panel.setFocusable(true);
            panel.setContentDescription("查看 "+item.optString("title")+" "+item.optString("sub"));
            panel.setOnClickListener(v->{if(!busy&&active())detail(item);});
        }
        if(page>0||r.optBoolean("more")){
            LinearLayout nav=row(body);
            if(page>0)button(nav,"上一页",false,()->{page--;load();});
            if(r.optBoolean("more"))button(nav,"下一页",false,()->{page++;load();});
        }
        if(!outcome.isEmpty()){notifyUser(outcome,false);outcome="";}
    }
    private String emptyText(){
        if(!query.isEmpty())return "试试更短的关键词，或清除搜索。";
        switch(section){
            case "news":return "可以保存文章标题、网址与摘要。";
            case "papers":return "添加一篇论文，跟踪阅读进度和笔记。";
            case "jobs":return "工作台收录的岗位会同步到这里。";
            case "vault":return trash?"移到回收站的私密记录会出现在这里。":"使用上方按钮写一条私密记录。";
            case "summaries":return "选择一段日期，先预览回顾再决定是否保存。";
            case "rules":return "可以从每月房租或固定订阅开始。";
            case "receipts":return "已关联的票据会显示在这里。";
            case "relations":return "在任务中心添加任务后，可以在这里设置上下级与目标。";
            default:return "新内容保存后，可按右上角的刷新查看。";
        }
    }

    private final class Form {
        final LinearLayout fields=NativeUi.column(a);
        final Map<String,ItemValue> values=new LinkedHashMap<>();
        final Map<String,EditText> edits=new LinkedHashMap<>();
        final Map<String,Spinner> selects=new LinkedHashMap<>();
        final List<String> choiceNames=new ArrayList<>();
        final List<DatePickerDialog> calendars=new ArrayList<>();
        TextView error;
        void text(String s){label(fields,s,15,MUTED,false);}
        EditText field(String key,String title,String original,int limit,boolean multi){
            TextView name=label(fields,title,15,INK,true);
            EditText e=new EditText(a);e.setId(View.generateViewId());e.setSaveEnabled(false);
            name.setLabelFor(e.getId());e.setHint(title);e.setContentDescription(title);
            e.setTextSize(16);e.setSingleLine(!multi);
            if(multi){e.setMinLines(3);e.setMaxLines(9);e.setGravity(Gravity.TOP|Gravity.START);}
            e.setFilters(new InputFilter[]{new InputFilter.LengthFilter(limit)});
            e.setText(original);NativeUi.styleInput(e);e.setMinimumHeight(dp(50));fields.addView(e);
            values.put(key,()->e.getText().toString().trim());edits.put(key,e);return e;
        }
        void date(String key,String title,String value){
            EditText e=field(key,title,value,10,false);e.setInputType(InputType.TYPE_CLASS_DATETIME|InputType.TYPE_DATETIME_VARIATION_DATE);
            e.setFocusable(false);
            e.setOnClickListener(v->{
                String[] s=(WorkbenchDeskPolicy.validDate(e.getText().toString())?e.getText().toString():today(0)).split("-");
                DatePickerDialog d=new DatePickerDialog(a,(picker,y,m,day)->e.setText(String.format(Locale.US,"%04d-%02d-%02d",y,m+1,day)),Integer.parseInt(s[0]),Integer.parseInt(s[1])-1,Integer.parseInt(s[2]));
                calendars.add(d);secure(d.getWindow());d.show();
            });
        }
        void amount(String key,String name){
            EditText e=field(key,name,"",10,false);e.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_FLAG_DECIMAL);
            values.put(key,()->{
                String raw=e.getText().toString().trim();
                if(WorkbenchDeskPolicy.cents(raw)<=0)throw new IllegalArgumentException("金额要大于 0，最多两位小数。");
                return raw;
            });
        }
        void pin(String key,String name){
            EditText e=field(key,name,"",12,false);e.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_VARIATION_PASSWORD);
            e.setImeOptions(Build.VERSION.SDK_INT>=26
                ? EditorInfo.IME_FLAG_NO_PERSONALIZED_LEARNING|EditorInfo.IME_ACTION_DONE : EditorInfo.IME_ACTION_DONE);
            if(Build.VERSION.SDK_INT>=26)e.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        }
        void choose(String key,String title,List<String> labels,List<String> ids,String current){
            if(labels.isEmpty())throw new IllegalArgumentException("请先在财务与账本中添加可用账户。");
            TextView name=label(fields,title,15,INK,true);Spinner sp=new Spinner(a);sp.setId(View.generateViewId());name.setLabelFor(sp.getId());
            sp.setPrompt(title);sp.setContentDescription(title);sp.setSaveEnabled(false);
            ArrayAdapter<String> adapter=new ArrayAdapter<>(a,android.R.layout.simple_spinner_item,labels);
            adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item);sp.setAdapter(adapter);
            int ix=ids.indexOf(current);
            if(ix<0&&current!=null&&!current.isEmpty())throw new IllegalArgumentException("原关联不在当前选项中，未自动替换。请刷新，或在网页核对。");
            sp.setSelection(Math.max(ix,0));sp.setMinimumHeight(dp(50));fields.addView(sp);
            values.put(key,()->ids.get(sp.getSelectedItemPosition()));selects.put(key,sp);choiceNames.add(key);
        }
        void choose(String key,String title,String current,String... names){choose(key,title,Arrays.asList(names),Arrays.asList(names),current);}
        void references(String key,String name,String jsonKey,String selected,boolean optional,String exclude)throws Exception{
            JSONArray list=data.getJSONArray(jsonKey);List<String> ids=new ArrayList<>(),labels=new ArrayList<>();
            if(optional){ids.add("");labels.add("不关联");}
            else{ids.add("");labels.add("请选择"+name);}
            for(int i=0;i<list.length();i++){
                JSONObject item=list.getJSONObject(i);String id=item.getString("id");
                if(id.equals(exclude))continue;
                String desc=item.getString("title");
                if(labels.contains(desc))desc+=" · "+id.substring(Math.max(0,id.length()-6));
                ids.add(id);labels.add(desc);
            }
            if(!optional&&ids.size()==1)throw new IllegalArgumentException("请在财务与账本中先添加一个可用账户。");
            choose(key,name,labels,ids,selected);
            if(!optional){ItemValue source=values.get(key);values.put(key,()->{
                String v=String.valueOf(source.get());if(v.isEmpty())throw new IllegalArgumentException("请选择"+name+"。");return v;
            });}
        }
        void check(String key,String title,boolean value){
            CheckBox box=new CheckBox(a);box.setText(title);box.setTextSize(16);box.setTextColor(INK);box.setChecked(value);box.setMinHeight(dp(48));box.setSaveEnabled(false);
            fields.addView(box);values.put(key,box::isChecked);
        }
        String get(String key)throws Exception{return String.valueOf(values.get(key).get());}
        JSONObject read()throws Exception{
            JSONObject result=new JSONObject();for(String k:values.keySet())result.put(k,values.get(k).get());return result;
        }
        void error(String message){error.setText(message);error.setVisibility(View.VISIBLE);}
    }
    private void form(String name,String submitLabel,Fill content,Submit action) {
        if(busy||!active())return;dismissOverlay();
        final Form f=new Form();LinearLayout shell=NativeUi.column(a);shell.setPadding(dp(18),dp(14),dp(18),dp(10));
        label(shell,name,20,INK,true);
        ScrollView sc=new ScrollView(a);sc.addView(f.fields);shell.addView(sc,new LinearLayout.LayoutParams(-1,0,1));
        f.error=label(shell,"",14,DANGER,false);f.error.setVisibility(View.GONE);f.error.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        try{content.apply(f);}catch(Exception e){notifyUser(e instanceof IllegalArgumentException?e.getMessage():"未能读取表单。",true);return;}
        final Dialog panel=new Dialog(a);panel.requestWindowFeature(Window.FEATURE_NO_TITLE);panel.setContentView(shell);
        LinearLayout controls=row(shell);
        button(controls,"返回",false,panel::dismiss);
        if(action!=null)button(controls,submitLabel,true,()->{
            f.error.setVisibility(View.GONE);
            try{action.run(f);}catch(IllegalArgumentException e){f.error(e.getMessage());}catch(Exception e){f.error("请检查所填内容后再试。");}
        });
        overlay=panel;secure(panel.getWindow());panel.setCanceledOnTouchOutside(false);
        panel.setOnDismissListener(v->{for(DatePickerDialog picker:f.calendars)picker.dismiss();if(overlay==panel)overlay=null;});
        panel.show();Window w=panel.getWindow();
        if(w!=null){
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT);
            w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            w.setBackgroundDrawable(NativeUi.shape(a,Color.WHITE,20));
            WindowCompat.setDecorFitsSystemWindows(w,false);
            ViewCompat.setOnApplyWindowInsetsListener(shell,(v,i)->{
                Insets p=i.getInsets(WindowInsetsCompat.Type.systemBars()|WindowInsetsCompat.Type.displayCutout()|WindowInsetsCompat.Type.ime());
                v.setPadding(dp(18)+p.left,dp(14)+p.top,dp(18)+p.right,dp(10)+p.bottom);return i;
            });ViewCompat.requestApplyInsets(shell);
        }
    }
    private void ask(String name,String summary,String approval,Runnable next) {
        if(!active()||busy)return;
        if(confirm!=null)confirm.dismiss();
        AlertDialog alert=new AlertDialog.Builder(a).setTitle(name).setMessage(summary)
            .setNegativeButton("返回检查",null).setPositiveButton(approval,(dialog,which)->{if(!busy&&active())next.run();}).create();
        secure(alert.getWindow());confirm=alert;alert.show();
    }
    private JSONObject ref(JSONObject item){return obj("id",item.optString("id"),"revision",item.optString("revision"));}
    private void issue(String action,JSONObject params,String summary) {
        if(host.blocked()||queue.pending()){
            String message="还有提交等待核对，处理后才能继续。";notifyUser(message,true);Toast.makeText(a,message,Toast.LENGTH_LONG).show();return;
        }
        if(Build.VERSION.SDK_INT<23){notifyUser("当前系统不支持安全保存提交，请在 Android 6 或以上使用。",true);return;}
        ask("请核对本次操作",summary,"确认保存",()->{
            if(!active()||host.blocked()||queue.pending())return;
            JSONObject command=obj("requestId",UUID.randomUUID().toString(),"action",action,"intent","save","payload",params);
            if(!queue.put(command)){
                Toast.makeText(a,"无法在本机安全保存原提交，尚未发送。请检查剩余空间和内容长度。",Toast.LENGTH_LONG).show();return;
            }
            dismissOverlay();pending();send(command,"save");
        });
    }
    private void pending(){
        queueView.removeAllViews();
        if(!queue.pending()||("vault".equals(area)&&grant.isEmpty())||("ledgerTools".equals(area)&&!revealed))return;
        JSONObject entry=queue.read();LinearLayout panel=card(queueView,0xFFFFF2DC);
        label(panel,"有一项提交需要核对",17,INK,true);
        if(entry==null){label(panel,"本机暂时无法解密原提交。请保留应用数据，先到工作台核对。",14,DANGER,false);return;}
        String action=entry.optString("action");
        boolean finance=action.startsWith("finance.")||action.startsWith("rule.")||action.equals("receipt.create");
        if(finance&&!"ledgerTools".equals(area)){label(panel,"请打开进阶账本并显示账目后再处理。",15,INK,false);return;}
        String id=entry.optString("requestId");String tail=id.substring(Math.max(0,id.length()-8));
        label(panel,"提交尾号 "+tail+"。先检查服务器是否已经保存，避免重复录入。",14,INK,false);
        LinearLayout controls=row(panel);
        button(controls,"核对结果",true,()->send(entry,"status"));
        button(controls,"重试",false,()->ask("使用原提交重试","将重发尾号 "+tail+" 的原始内容，服务器会按同一编号核对。","确认重试",()->send(entry,"save")));
        button(controls,"放弃",false,()->ask("放弃未完成提交","会停止本次未完成的写入，已经保存的内容将保留。","确认放弃",()->send(entry,"discard")));
    }
    private void send(JSONObject entry,String intent){
        if(!active()||busy||!queue.pending())return;
        if(host.blocked()&&"save".equals(intent)){notifyUser("请先完成工作台同步。",true);return;}
        String id=entry.optString("requestId"),action=entry.optString("action");
        if("receipt.create".equals(action)){sendReceipt(entry,intent);return;}
        JSONObject command=obj("action",action,"requestId",id,"payload",entry.optJSONObject("payload"),"intent",intent);
        call("command",command,res->{
            String state=res.getString("state");
            if(!WorkbenchDeskPolicy.receipt(id,res.getString("requestId"),action,res.getString("operation"),res.getString("id"),state,intent))
                throw new IllegalArgumentException();
            if("not-confirmed".equals(state)){notifyUser("尚未查到保存回执，可以用原编号重试或放弃。",true);return;}
            if(!queue.clear(id)){notifyUser("服务器已回复，本机未成功清理。请再次核对。",true);return;}
            if("applied".equals(state)){host.saved();outcome="已经保存到工作台";}else outcome="已放弃未保存的提交";
            page=0;load();
        });
    }
    private void unlock(boolean configured){
        LinearLayout intro=card(body,NativeUi.MINT);
        label(intro,configured?"私密空间已锁定":"设置独立密码",22,GREEN,true);
        label(intro,"只在本次前台查看期间解锁，最长 5 分钟。关闭页面或切换到后台会自动锁定。",16,INK,false);
        label(intro,"密码用于控制访问，记录保存在私人工作台。请妥善记住密码。",14,MUTED,false);
        button(body,configured?"输入独立密码":"设置密码并解锁",true,()->{
            form(configured?"解锁私密空间":"设置独立密码",configured?"解锁":"确认设置",f->{
                f.pin("pin","6 至 12 位数字");if(!configured)f.pin("second","再输入一次");
            },f->{
                String value=f.get("pin");
                if(!value.matches("[0-9]{6,12}"))throw new IllegalArgumentException("请输入 6 至 12 位数字。");
                if(!configured&&!value.equals(f.get("second")))throw new IllegalArgumentException("两次输入不一致。");
                for(EditText e:f.edits.values())e.setText("");
                dismissOverlay();
                call("vault.unlock",obj("setup",!configured,"pin",value),r->{
                    String token=r.getString("grant");if(!token.matches("[0-9]{13}\\.[\\w-]{43}"))throw new IllegalArgumentException();
                    grant=token;handler.postDelayed(()->{if(!closed&&grant.equals(token))lock();},295000L);load();
                });
            });
        });
    }
    private void vaultForm(JSONObject item) {
        form(item==null?"新建私密记录":"编辑私密记录","检查内容",f->{
            f.field("title","标题",item==null?"":item.optString("title"),160,false);
            f.field("content","正文",item==null?"":item.optString("body"),6000,true);
        },f->{
            if(f.get("title").isEmpty())throw new IllegalArgumentException("请填写标题。");
            JSONObject p=item==null?obj():ref(item);p.put("title",f.get("title")).put("content",f.get("content"));
            issue(item==null?"vault.add":"vault.edit",p,"把这条记录保存到私密空间。普通记录列表不会显示它。");
        });
    }

    private void detail(JSONObject r){
        form(caption(section)+"详情","",f->{
            label(f.fields,r.optString("title"),21,INK,true);f.text(r.optString("sub"));
            if(!r.optString("body").isEmpty())label(f.fields,r.optString("body"),16,INK,false);
            String url=r.optString("url");
            if(url.startsWith("https://")&&Uri.parse(url).getHost()!=null){
                button(f.fields,"查看来源",false,()->ask("在浏览器中打开",url,"打开",()->{
                    try{a.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));}
                    catch(Exception ex){Toast.makeText(a,"没有可打开此网址的浏览器。",Toast.LENGTH_SHORT).show();}
                }));
            }
            switch(section){
                case "news":case "hidden":
                    button(f.fields,r.optBoolean("favorite")?"取消收藏":"收藏",true,()->newsAction(r,"favorite"));
                    button(f.fields,r.optBoolean("read")?"标记为未读":"标记为已读",false,()->newsAction(r,"read"));
                    button(f.fields,r.optBoolean("ignored")?"移回资讯":"隐藏这条资讯",false,()->newsAction(r,"ignored"));break;
                case "papers":case "jobs":
                    button(f.fields,"papers".equals(section)?"阅读进度和笔记":"收藏和岗位备注",true,()->editReading(r));break;
                case "relations":
                    button(f.fields,"选择目标和上级任务",true,()->linkTask(r));
                    if(r.optString("parent").isEmpty())button(f.fields,"添加子任务",false,()->subtask(r));break;
                case "goalTools":
                    button(f.fields,"修改目标颜色",false,()->changeColor(r));
                    button(f.fields,"删除独立目标",false,()->removeGoal(r)).setTextColor(DANGER);break;
                case "ledger":
                    if(Arrays.asList("支出","预付款","应付").contains(r.optString("type")))
                        button(f.fields,"退款或报销",true,()->refund(r));
                    if(!r.optBoolean("linked")&&Arrays.asList("收入","支出").contains(r.optString("type")))
                        button(f.fields,"按分类拆分金额",false,()->split(r));
                    button(f.fields,"添加票据照片",false,()->receipt(r));
                    break;
                case "receipts":button(f.fields,"查看票据",false,()->viewReceipt(r));break;
                case "rules":
                    boolean enabled=r.optBoolean("enabled");
                    if(enabled)button(f.fields,"确认本期入账",true,()->issue("rule.post",ref(r),r.optString("title")+"\n"+r.optString("sub")+"\n到期后将记一笔账，并将下次日期推进一个周期。"));
                    button(f.fields,enabled?"暂停":"启用",false,()->{
                        JSONObject p=ref(r);try{p.put("enabled",!enabled);}catch(Exception ex){return;}
                        issue("rule.toggle",p,(enabled?"暂停":"启用")+"此规则，保留已记账目。");
                    });break;
                case "vault":
                    if(!trash&&r.optBoolean("editable"))button(f.fields,"编辑记录",true,()->vaultForm(r));
                    button(f.fields,trash?"恢复记录":"移到回收站",false,()->issue(trash?"vault.restore":"vault.trash",ref(r),trash?"将记录恢复到私密空间。":"记录可在私密回收站中恢复。"));
                    break;
            }
            if(Arrays.asList("news","papers","jobs","inbox").contains(section))button(f.fields,"转成任务",false,()->{
                JSONObject p=ref(r);try{p.put("section",section);}catch(Exception ex){return;}
                issue("item.task",p,"在任务收件箱里新增“"+r.optString("title")+"”。"+("inbox".equals(section)?"原收件项会标记为已整理。":""));
            });
        },null);
    }
    private void newsAction(JSONObject item,String what){
        JSONObject p=ref(item);try{
            for(String k:new String[]{"favorite","read","ignored"})p.put(k,item.optBoolean(k)^what.equals(k));
            issue("news.edit",p,item.optString("title")+"\n"+(p.getBoolean("favorite")?"已收藏":"未收藏")+"，"+(p.getBoolean("read")?"已读":"未读")+"，"+(p.getBoolean("ignored")?"隐藏":"显示"));
        }catch(Exception ignored){notifyUser("请重新读取资讯。",true);}
    }
    private void addReading(boolean paper){
        form(paper?"加入论文":"保存资讯","核对",f->{
            f.field("title","标题","",paper?300:160,false);
            f.field(paper?"authors":"source",paper?"作者":"来源","",paper?500:100,false);
            f.field("url","原文网址（可选）","",1200,false).setInputType(InputType.TYPE_CLASS_TEXT|InputType.TYPE_TEXT_VARIATION_URI);
            f.field(paper?"note":"summary",paper?"阅读笔记":"摘要","",paper?1200:3000,true);
        },f->{
            if(f.get("title").isEmpty())throw new IllegalArgumentException("请填写标题。");
            if(!f.get("url").isEmpty()&&(!f.get("url").startsWith("https://")||Uri.parse(f.get("url")).getHost()==null))
                throw new IllegalArgumentException("网址需以 https:// 开头。");
            issue(paper?"paper.add":"news.add",f.read(),"加入"+(paper?"论文库":"资讯列表")+"，保留原文链接。\n"+f.get("title"));
        });
    }
    private void editReading(JSONObject item){
        boolean paper="papers".equals(section);
        form(paper?"阅读进度和笔记":"岗位跟进","核对",f->{
            if(paper){
                String original=item.optString("state");
                List<String> states=new ArrayList<>(Arrays.asList("待读","准备阅读","阅读中","已读","已精读","已复现","暂不阅读"));
                if(!states.contains(original))states.add(original);
                f.choose("state","进度",states,states,original);
            }else f.check("favorite","收藏岗位",item.optBoolean("favorite"));
            f.field("note","备注",item.optString("note"),1200,true);
        },f->{
            JSONObject p=ref(item);p.put("note",f.get("note"));
            if(paper)p.put("state",f.get("state"));else p.put("favorite",f.read().getBoolean("favorite"));
            issue(paper?"paper.edit":"job.edit",p,"更新“"+item.optString("title")+"”的状态和备注。");
        });
    }
    private void linkTask(JSONObject r){
        form("任务关联","核对",f->{
            f.text(r.optString("title"));
            f.references("project","所属目标","projects",r.optString("project"),true,null);
            f.references("parent","上级任务","parents",r.optString("parent"),true,r.optString("id"));
            f.text("只能选择顶层任务。已有子任务的项目不能再移到其他任务下。");
        },f->issue("task.link",ref(r).put("project",f.get("project")).put("parent",f.get("parent")),
            "所属目标  "+f.selects.get("project").getSelectedItem()+"\n上级任务  "+f.selects.get("parent").getSelectedItem()));
    }
    private void subtask(JSONObject r){
        form("添加子任务","核对",f->{
            f.field("title","子任务名称","",160,false);
            f.field("minutes","预计时长（分钟）","25",4,false).setInputType(InputType.TYPE_CLASS_NUMBER);
        },f->{
            if(f.get("title").isEmpty()||!f.get("minutes").matches("[1-9][0-9]{0,3}")||Integer.parseInt(f.get("minutes"))>1440)throw new IllegalArgumentException("请填写名称和 1 至 1440 分钟的时长。");
            issue("task.child",ref(r).put("title",f.get("title")).put("minutes",Integer.parseInt(f.get("minutes"))),
                "在“"+r.optString("title")+"”下添加“"+f.get("title")+"”，预计 "+f.get("minutes")+" 分钟。");
        });
    }
    private void changeColor(JSONObject r){
        List<String> colors=new ArrayList<>(Arrays.asList("#235844","#557F75","#4E708B","#A35B44","#916C38","#76528b"));
        List<String> names=new ArrayList<>(Arrays.asList("松绿","苔绿","湖蓝","陶红","琥珀","藤紫"));
        if(!colors.contains(r.optString("color"))){colors.add(r.optString("color"));names.add("原来的颜色");}
        form("目标颜色","核对",f->f.choose("color","选择颜色",names,colors,r.optString("color")),f->issue("goal.color",ref(r).put("color",f.get("color")),
            "将“"+r.optString("title")+"”改为"+f.selects.get("color").getSelectedItem()+"。"));
    }
    private void removeGoal(JSONObject r){
        form("删除独立目标","继续核对",f->{
            f.text("删除后无法撤销。有关联任务或里程碑的目标会保留。请输入完整名称确认。");
            f.text(r.optString("title"));f.field("confirm","目标名称","",160,false);
        },f->{
            if(!r.optString("title").equals(f.get("confirm")))throw new IllegalArgumentException("名称不一致，没有删除。");
            issue("goal.remove",ref(r).put("confirm",f.get("confirm")),"永久删除目标“"+r.optString("title")+"”。");
        });
    }
    private void moneyFields(Form f,String account)throws Exception{
        f.amount("amount","金额（元）");f.references("account","账户","accounts",account,false,null);
        f.date("date","记账日期（北京时间）",today(0));f.field("note","备注","",1000,true);
    }
    private String moneySummary(Form f)throws Exception{
        return f.get("type")+"  ¥"+f.get("amount")+"\n账户  "+f.selects.get("account").getSelectedItem()+"\n日期  "+f.get("date");
    }
    private void borrow(){
        form("登记借贷与预付","核对",f->{
            f.choose("type","类型","借入","借入","借出","预付款","应付");
            f.field("category","分类","往来",60,false);moneyFields(f,"");f.text("这里只记账，不会转移银行资金。");
        },f->{if(f.get("category").isEmpty())throw new IllegalArgumentException("请输入分类。");issue("finance.borrow",f.read(),moneySummary(f)+"\n分类  "+f.get("category"));});
    }
    private void refund(JSONObject r){
        form("退款或报销","核对",f->{
            f.text(r.optString("title")+" · "+r.optString("category"));f.text("仅登记已到账金额。退款和报销合计不能超过原支出。");
            f.choose("type","类型","退款","退款","报销");moneyFields(f,r.optString("account"));
        },f->{
            JSONObject p=f.read();if(WorkbenchDeskPolicy.cents(f.get("amount"))>WorkbenchDeskPolicy.cents(r.optString("amount")))throw new IllegalArgumentException("金额超过原支出。");
            issue("finance.return",p.put("id",r.optString("id")).put("revision",r.optString("revision")),moneySummary(f)+"\n关联原账目  "+r.optString("title"));
        });
    }
    private void split(JSONObject r){
        form("拆分账目","核对",f->{
            f.text("原金额 ¥"+r.optString("amount")+"。填写 2 至 20 项，合计应与原金额一致。");
            LinearLayout sub=NativeUi.column(a);f.fields.addView(sub);
            final int[] n={0};Runnable more=()->{
                if(n[0]>=20)return;int i=++n[0];
                f.field("cat"+i,"第 "+i+" 项分类",i==1?r.optString("category"):"",60,false);
                f.amount("amt"+i,"第 "+i+" 项金额");
            };
            more.run();more.run();button(f.fields,"再加一项",false,more);
        },f->{
            JSONArray parts=new JSONArray();long sum=0;StringBuilder summary=new StringBuilder();
            for(int i=1;f.values.containsKey("cat"+i);i++){
                String cat=f.get("cat"+i);if(cat.isEmpty()&&i>2&&f.edits.get("amt"+i).getText().length()==0)continue;
                if(cat.isEmpty())throw new IllegalArgumentException("请补充分类。");
                String amt=f.get("amt"+i);sum+=WorkbenchDeskPolicy.cents(amt);parts.put(obj("amount",amt,"category",cat));
                summary.append(cat).append("  ¥").append(amt).append("\n");
            }
            if(sum!=WorkbenchDeskPolicy.cents(r.optString("amount")))throw new IllegalArgumentException("合计必须等于原金额 ¥"+r.optString("amount")+"。");
            issue("finance.split",ref(r).put("parts",parts),summary+"原账目将移出普通列表，总额保持不变。");
        });
    }
    private void newRule(){
        form("新建周期收支","核对",f->{
            f.field("title","名称","",160,false);f.choose("type","类型","支出","支出","收入");
            f.field("category","分类","订阅服务",60,false);f.amount("amount","每期金额");
            f.references("account","账户","accounts","",false,null);
            f.choose("frequency","频率","每月","每天","每周","每月","每年");f.date("date","首次日期（北京时间）",today(0));
            f.text("建立规则不会立即入账。可在周期收支里核对本期。");
        },f->{if(f.get("title").isEmpty()||f.get("category").isEmpty())throw new IllegalArgumentException("请填写名称和分类。");
            issue("rule.create",f.read(),f.get("title")+" · "+f.get("frequency")+"\n"+moneySummary(f));});
    }
    private void review(){
        form("生成回顾","生成预览",f->{
            f.choose("kind","保存类型","周回顾","周回顾","月回顾","季度回顾","年度回顾","自定义回顾");
            f.date("start","开始日期",today(-6));f.date("end","结束日期",today(0));
            f.selects.get("kind").setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
                @Override public void onNothingSelected(AdapterView<?> p){}
                @Override public void onItemSelected(AdapterView<?> p,View v,int i,long id){
                    if(i<=3)f.edits.get("start").setText(today(new int[]{-6,-29,-89,-364}[i]));
                }
            });
            f.check("ai","使用已配置的 AI 撰写",false);
            f.text("默认根据工作台记录生成。启用 AI 将发送这段日期的汇总数字，可能消耗额度，不发送私密原文、财务金额和照片。");
        },f->{
            String start=f.get("start"),end=f.get("end"),kind=f.get("kind");boolean ai=f.read().getBoolean("ai");
            if(start.compareTo(end)>0)throw new IllegalArgumentException("开始日期不能晚于结束日期。");
            Runnable run=()->{
                dismissOverlay();call("review.preview",obj("start",start,"end",end,"ai",ai),v->{
                    JSONObject stats=v.getJSONObject("stats");
                    form("回顾预览","核对保存",draft->{
                        draft.text(start+" 至 "+end+"\n"+stats.optInt("eventCount")+" 条记录，完成 "+stats.optInt("completedSchedules")+" 项日程，"+stats.optInt("photoCount")+" 张照片");
                        draft.field("title","标题",end+" "+kind,160,false);
                        draft.field("content","可以修改后再保存",v.getString("content"),7500,true);
                        draft.text("同类同周期已有回顾时会保留旧版。");
                    },draft->{
                        if(draft.get("title").isEmpty()||draft.get("content").isEmpty())throw new IllegalArgumentException("请补全标题和正文。");
                        issue("summary.save",draft.read().put("start",start).put("end",end).put("kind",kind).put("provider",v.getString("provider")),
                            "保存回顾“"+draft.get("title")+"”。");
                    });
                });
            };
            if(ai)ask("使用 AI 撰写","确认发送汇总数字并使用已配置的模型额度。生成后可以先看再保存。","确认生成",run);else run.run();
        });
    }

    private boolean pickingReceipt;
    private NativeBackupTransfer.Listener fileUi(){
        return new NativeBackupTransfer.Listener(){
            @Override public boolean active(){return NativeDeskSheet.this.active();}
            @Override public void progress(String s){if(active())notifyUser(s,false);}
            @Override public void finish(String s,boolean ok){
                busy=false;if(!active())return;
                if(ok){
                    host.saved();
                    backupResult=s;
                    Toast.makeText(a,s,Toast.LENGTH_LONG).show();
                    load();
                }else notifyUser(s,true);
            }
            @Override public void preview(JSONObject p){
                if(!active())return;
                int conflicts=p.optInt("conflicts");
                String text="可识别 "+p.optInt("supportedRows")+" 行，冲突 "+conflicts+" 行。\n"
                    +(p.optBoolean("hasAttachments")?"附件 "+p.optInt("files")+" 个。":"只有数据，不包含附件原件。")
                    +(p.optBoolean("includePrivate")?"\n含私密内容。":"")
                    +(p.optInt("unsupportedRows")>0?"\n不支持的 "+p.optInt("unsupportedRows")+" 行将跳过。":"")
                    +"\n\n只合并缺少的记录和文件，保留当前版本。尚未写入数据。";
                AlertDialog alert=new AlertDialog.Builder(a).setTitle("恢复预览").setMessage(text)
                    .setNegativeButton("取消",(v,w)->{transfer.detach();busy=false;notifyUser("已取消，没有恢复数据。",false);})
                    .setPositiveButton("确认合并",(v,w)->{if(active())transfer.restore();}).create();
                alert.setOnCancelListener(d->{transfer.detach();busy=false;notifyUser("已取消恢复。",false);});
                secure(alert.getWindow());confirm=alert;alert.show();
            }
        };
    }
    private void runFile(String format,boolean includePrivate,String token) {
        dismissOverlay();busy=true;notifyUser("请选择文件位置。",false);
        if("import".equals(format))transfer.inspect(bridge,email,includePrivate?token:"",fileUi());
        else transfer.export(bridge,email,includePrivate?token:"",format,today(0),fileUi());
    }
    private void chooseFile(String format,boolean includePrivate){
        String text="import".equals(format)?"选择文件后会先显示预览。仅在确认后合并。":
            (format.equals("tar")?"将导出记录与附件。":"将导出记录和附件清单，不含原始文件。")+
            "\n文件本身未加密，请选择只有你能访问的位置。";
        if(!includePrivate){ask("文件操作",text,"继续",()->runFile(format,false,""));return;}
        form("验证独立密码","验证并选择文件",f->{
            f.text(text);f.text("私密备份可能包含财务和健康数据。本次验证仅用于这次传输。");f.pin("pin","独立密码");
        },f->{
            String value=f.get("pin");if(!value.matches("[0-9]{6,12}"))throw new IllegalArgumentException("请输入有效密码。");
            f.edits.get("pin").setText("");dismissOverlay();
            call("vault.unlock",obj("setup",false,"pin",value),r->runFile(format,true,r.getString("grant")));
        });
    }
    private void backup(){
        call("backup.history",obj(),r->{
            if(!backupResult.isEmpty()){notifyUser(backupResult,false);backupResult="";}
            boolean configured=r.optBoolean("configured");
            LinearLayout panel=card(body,NativeUi.MINT);
            label(panel,"带走一份自己的记录",20,GREEN,true);
            label(panel,"数据文件适合保存文字和结构。完整包还包含附件。恢复前会预览冲突，只补充缺失内容。",15,INK,false);
            CheckBox include=new CheckBox(a);include.setText("包含私密、财务与健康数据");include.setTextSize(15);
            include.setTextColor(INK);include.setMinHeight(dp(48));include.setEnabled(configured);include.setSaveEnabled(false);panel.addView(include);
            if(!configured)label(panel,"要处理私密备份，请先到私密空间设置独立密码。",14,MUTED,false);
            button(body,"导出完整包（TAR）",true,()->chooseFile("tar",include.isChecked()));
            button(body,"导出数据（JSON）",false,()->chooseFile("json",include.isChecked()));
            button(body,"选择文件并预览恢复",false,()->chooseFile("import",include.isChecked()));
            label(body,"手机导入支持 24 MB 以内的 JSON 或 TAR 文件。已保存的密码、会话与待核对回执不会随备份迁移。",14,MUTED,false);
            label(body,"最近的备份活动",19,INK,true);
            JSONArray history=r.getJSONArray("history");
            if(history.length()==0)label(body,"还没有备份记录。",15,MUTED,false);
            for(int i=0;i<history.length();i++){
                JSONObject info=history.getJSONObject(i);LinearLayout item=card(body,Color.WHITE);
                String kind=info.optString("kind");
                String type="export".equals(kind)?"导出备份":"restore".equals(kind)?"恢复记录":
                    "snapshot-restore".equals(kind)?"快照恢复":"automatic".equals(kind)?"工作台快照":
                    "drill".equals(kind)?"恢复演练":"备份活动";
                if("failed".equals(info.optString("status"))) type+="（失败）";
                label(item,type+"    "+info.optInt("rows")+" 行，"+info.optInt("files")+" 个文件",16,INK,true);
                label(item,info.optString("createdAt").replace("T"," ").replace("Z","")+"（UTC）",14,MUTED,false);
            }
        });
    }
    private void receipt(JSONObject row){
        if(queue.pending()||host.blocked()){Toast.makeText(a,"请先核对已有提交。",Toast.LENGTH_LONG).show();return;}
        ask("为这笔账添加票据","仅上传你选择的图片副本，最大 512 KB，不会转入普通相册或自动调用 AI。","选择图片",()->{
            dismissOverlay();pickingReceipt=true;
            host.photo((photo,err)->{
                pickingReceipt=false;
                if(!active()||photo==null){if(active())notifyUser("未选择有效图片，没有上传。",true);return;}
                form("核对票据","确认关联",f->{
                    ImageView preview=new ImageView(a);preview.setImageBitmap(photo.preview);preview.setAdjustViewBounds(true);preview.setContentDescription("票据副本");
                    preview.setMaxHeight(dp(320));f.fields.addView(preview);
                    f.text("关联 "+row.optString("title")+" · "+row.optString("category"));
                },f->{
                    JSONObject p=obj("transaction",row.getString("id"),"expectedRevision",row.getString("revision"),"sha256",WorkbenchContentPolicy.sha(photo.jpeg));
                    JSONObject command=obj("requestId",UUID.randomUUID().toString(),"action","receipt.create","intent","save","payload",p,"image",photo.base64);
                    if(host.blocked()||!queue.put(command))throw new IllegalArgumentException("未能安全保存原提交，请核对本机空间。");
                    dismissOverlay();pending();sendReceipt(command,"save");
                });
            });
        });
    }
    private void sendReceipt(JSONObject entry,String intent){
        if(!active()||busy)return;
        String id=entry.optString("requestId"),action=entry.optString("action");
        boolean upload="save".equals(intent);
        JSONObject command=obj("expectedAccount",email,"action",upload?action:"status".equals(intent)?"content.status":"content.discard","requestId",id,
            "payload",upload?entry.optJSONObject("payload"):obj("action",action,"payload",entry.optJSONObject("payload")));
        final int ticket=++epoch;busy=true;notifyUser("正在核对票据…",false);
        MobileApiBridge.Callback cb=envelope->{
            if(closed||ticket!=epoch)return;busy=false;
            if(!active()){close();return;}
            try{
                if(!WorkbenchContentPolicy.response(envelope.optInt("status"),envelope.optString("type"),envelope.optString("url"),origin,"/api/mobile-content-actions"))throw new IllegalArgumentException();
                JSONObject r=new JSONObject(envelope.getString("body"));
                if(!email.equals(r.getJSONObject("user").getString("email"))||r.getInt("schemaVersion")!=1||!id.equals(r.getString("requestId"))||
                   !WorkbenchContentPolicy.receipt(id,r.getString("operation"),action,r.getString("id"),"",r.getString("state"),"status".equals(intent)))throw new IllegalArgumentException();
                if("not-confirmed".equals(r.getString("state"))){notifyUser("未查到回执，可以使用原编号重试。",true);return;}
                if(!queue.clear(id))throw new IllegalArgumentException();
                outcome="applied".equals(r.getString("state"))?"票据已关联到账目。":"已放弃未提交的票据。";load();
            }catch(Exception e){notifyUser("票据提交待核对，请先核对结果再重试。",true);pending();}
        };
        if(upload){
            try{
                byte[] image=android.util.Base64.decode(entry.getString("image"),android.util.Base64.NO_WRAP);
                if(!WorkbenchContentPolicy.sha(image).equals(entry.getJSONObject("payload").getString("sha256")))throw new IllegalArgumentException();
                bridge.requestContentPhoto(command,NativeNutritionPhotoPicker.Photo.fromPending(image),cb);
            }catch(Exception e){busy=false;notifyUser("无法读取原始副本，请先核对上次提交。",true);}
        }else bridge.request("/api/mobile-content-actions",command,cb);
    }
    private void viewReceipt(JSONObject r){
        ask("保存票据副本","票据可能包含财务信息。请把文件保存到受保护的位置。","选择保存位置",()->{
            dismissOverlay();busy=true;transfer.document(bridge,email,r,fileUi());
        });
    }
}
