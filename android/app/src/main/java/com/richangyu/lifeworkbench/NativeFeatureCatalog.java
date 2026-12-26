package com.richangyu.lifeworkbench;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** Local navigation metadata only: no account, endpoint, or network state. */
final class NativeFeatureCatalog {
    enum Scope { ALL, NATIVE, WEB }

    static final class Entry {
        final String key;
        final String title;
        final String description;
        final String icon;
        final boolean nativeInApp;
        private final String searchable;

        Entry(String key, String title, String description, String icon,
              boolean nativeInApp, String keywords) {
            this.key = key;
            this.title = title;
            this.description = description;
            this.icon = icon;
            this.nativeInApp = nativeInApp;
            this.searchable = (title + " " + description + " " + keywords).toLowerCase(Locale.ROOT);
        }
    }

    private static final List<Entry> ENTRIES = Collections.unmodifiableList(Arrays.asList(
        new Entry("nutrition", "热量与饮食", "拍照或手填一餐，查看热量、营养素与饮水。", "nutrition", true,
            "卡路里 食物 早餐 午餐 晚餐 饮食 健康"),
        new Entry("work-hours", "兼职工时", "创建兼职项目、记录工时，结束后核对应收，到账再记收入。", "briefcase", true,
            "兼职 打卡 工时 工作 时长"),
        new Entry("records", "生活记录", "写下生活与想法，查看已同步到手机的记录。", "records", true,
            "日记 笔记 记录 文字"),
        new Entry("schedule", "日程安排", "安排时间、筛选日程；浏览历史与分页，分清计划与实际执行。", "schedule", true,
            "行程 时间表 日历 安排 提醒"),
        new Entry("checkin", "专注打卡", "开始或结束打卡，保存实际投入的时间。", "timer", true,
            "专注 学习 计时 打卡"),
        new Entry("capture", "随手收集", "先记到收件箱，可以再转成任务。", "inbox", true,
            "收件箱 灵感 收集"),
        new Entry("ai", "AI 助手", "询问与规划，预览确认后保存；需要工作台配置模型。", "ai", true,
            "ai 人工智能 计划 问答"),

        new Entry("drafts", "本机草稿", "离线记录，联网后逐条确认。", "edit", true,
            "离线 草稿 同步 恢复"),
        new Entry("tasks", "任务中心", "新建、修改和完成任务，筛选今天的重点。", "tasks", true,
            "任务 待办 截止 今日重点 逾期 优先级"),
        new Entry("finance", "财务与账本", "记账、转账、维护账户和预算，查看进阶账本。", "wallet", true,
            "记账 财务 收入 支出 钱 预算"),
        new Entry("settlement", "兼职项目与结算", "按实际到账金额分次收款，查看待结算项目。", "coins", true,
            "兼职 收入 应收 结算 工资"),
        new Entry("photos", "相册与照片", "上传、查看、分组与收藏照片。", "photo", true,
            "相册 照片 图片"),
        new Entry("tables", "表格与专题", "建表、增改数据、恢复删行。保留复杂字段原样。", "table", true,
            "表格 专题 看板 数据库"),
        new Entry("organize", "任务与目标", "关联目标、组织子任务，整理收件箱。", "branch", true,
            "任务关联 上级 配色 子任务 收件箱 删除"),
        new Entry("ledgerTools", "进阶账本", "借贷、拆账、退款报销、票据与周期收支。", "receipt", true,
            "账单 财务 拆分 预付款 账目 循环"),
        new Entry("history", "回顾与故事", "按日期生成回顾，查看历史总结与照片故事。", "book", true,
            "回顾 总结 历史 AI 周报 月报 年度 照片"),
        new Entry("intelligence", "情报与资讯", "阅读资讯、整理论文、跟进岗位，把内容转成任务。", "news", true,
            "情报 资讯 新闻 热点 研究 求职"),
        new Entry("review", "周期回顾", "查看近 7、30、90 天统计，或选择日期写回顾。", "chart", true,
            "回顾 总结 周报 月报"),
        new Entry("goals", "目标管理", "设置目标、进度和里程碑。", "goal", true,
            "任务 待办 目标 目标管理"),
        new Entry("backup", "备份与恢复", "导出数据和附件，预览后合并缺失内容。", "backup", true,
            "备份 恢复 导入 导出"),
        new Entry("advancedWeb", "高级设置", "自动化规则、自定义看板与私密空间的密码重置。", "settings", false,
            "网站 网页 高级设置 自动化 隐私 私密"),
        new Entry("vault", "私密空间", "用独立密码查看、编辑和恢复私密记录。", "lock", true,
            "私密 隐私 密码")
    ));

    static final String[] SECTIONS = {"日常记录", "学习与计划", "收支与兼职", "回顾与工具"};
    private static final String[][] GROUPS = {
        {"records","schedule","checkin","nutrition","capture","photos"},
        {"tasks","goals","organize","tables","intelligence","ai"},
        {"finance","ledgerTools","work-hours","settlement"},
        {"review","history","drafts","vault","backup","advancedWeb"}
    };
    private static final String DEFAULTS = "records,schedule,tasks,nutrition,finance,work-hours";
    static final int SHORTCUT_LIMIT=6;

    static List<Entry> group(int index,List<Entry> matches) {
        ArrayList<Entry> ordered=new ArrayList<>();
        for(String key:GROUPS[index])for(Entry e:matches)if(e.key.equals(key))ordered.add(e);
        return ordered;
    }

    static String shortTitle(Entry item,boolean home) {
        switch(item.key) {
            case "records": return home?"写记录":"生活记录";
            case "schedule": return home?"安排日程":"日程安排";
            case "work-hours": return "兼职工时";
            case "nutrition": return home?"记一餐":"热量与饮食";
            case "finance": return home?"记账":"财务与账本";
            case "settlement": return "项目结算";
            default:return item.title;
        }
    }

    static List<Entry> shortcuts(String value) {
        ArrayList<Entry> chosen=new ArrayList<>();
        if(value!=null&&value.length()<256){
            for(String key:value.split(",")){
                for(Entry e:ENTRIES)if(e.nativeInApp && e.key.equals(key)&&!chosen.contains(e))chosen.add(e);
                if(chosen.size()==SHORTCUT_LIMIT)break;
            }
        }
        return chosen.isEmpty()?shortcuts(DEFAULTS):Collections.unmodifiableList(chosen);
    }

    static int columns(int width,float scale,int count) {
        if(Float.isNaN(scale)||Float.isInfinite(scale)||scale<=0||scale>1.6f||width<300)return 1;
        int available=(int)((width-36)/scale);
        if(available>=545)return Math.min(6,count);
        if(available>=300 && count!=4)return Math.min(3,count);
        if(available>=180)return Math.min(2,count);
        return 1;
    }

    static List<Entry> search(String query, Scope scope) {
        String normalized = query == null ? "" : query.replace('\u3000', ' ').trim().toLowerCase(Locale.ROOT);
        String[] terms = normalized.isEmpty() ? new String[0] : normalized.split("\\s+");
        List<Entry> matches = new ArrayList<>();
        for (Entry entry : ENTRIES) {
            if (scope == Scope.NATIVE && !entry.nativeInApp) continue;
            if (scope == Scope.WEB && entry.nativeInApp) continue;
            boolean matchesAll = true;
            for (String term : terms) {
                if (!entry.searchable.contains(term)) { matchesAll = false; break; }
            }
            if (matchesAll) matches.add(entry);
        }
        return Collections.unmodifiableList(matches);
    }
}
