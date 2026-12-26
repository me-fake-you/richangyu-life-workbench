package com.richangyu.lifeworkbench;

/** Only a completed, successful document can initiate the first mobile read.
 * Keep provider login and verification pages visible even for 401/403 replies.
 * Never include a provider's URL, response text or challenge details in a report. */
final class WorkbenchConnectionPolicy {
    enum Stage {
        LOADING("authorization", "正在打开登录页…", false),
        SIGN_IN("authorization-required", "请在下方登录，完成后会自动返回。", false),
        LIMITED("access-limited", "访问受限。请查看下方提示或点“帮助”。", false),
        WAIT("rate-limited", "请求次数较多，请稍后再试。", true),
        ADDRESS("address-unavailable", "没有找到工作台登录页", true),
        SERVICE("service-unavailable", "工作台暂时无法响应", true),
        NETWORK("page-load-failed", "登录页没有加载成功", true),
        CERTIFICATE("certificate-error", "无法确认网站身份", true),
        READING("reading", "正在读取工作台…", false),
        READ_FAILED("read-failed", "还没有读取到工作台数据", true);

        final String report;
        final String label;
        final boolean problem;
        Stage(String report, String label, boolean problem) {
            this.report = report;
            this.label = label;
            this.problem = problem;
        }
        String guidance() {
            switch (this) {
                case CERTIFICATE:
                    return "网站的安全证书未通过验证，连接已停止。请核对工作台地址和手机时间。不要忽略证书警告或安装陌生证书。";
                case NETWORK:
                    return "请检查手机能否联网，再点“重新加载”。曾经登录过的账号可返回首页，先写本机草稿。";
                case ADDRESS:
                    return "请核对 HTTPS 根地址。自建工作台还需支持手机登录页。";
                case LIMITED:
                    return "请先查看网页的验证或权限提示。如果无法继续，请确认你的账号有权访问这个工作台，必要时联系站点管理员。";
                case WAIT:
                    return "请等一会儿再试，连续刷新可能延长等待时间。";
                case SERVICE:
                    return "请稍后重新加载。如果问题持续，请核对站点服务状态。";
                case READ_FAILED:
                    return "请核对工作台地址、网络及服务状态，再重新加载。如果刚才提交过内容，请先同步核对结果。";
                default:
                    return "请在 App 内完成登录，看到“已同步”后即可使用。请勿向他人提供密码、登录链接或验证码。";
            }
        }
    }

    private Stage stage = Stage.LOADING;
    Stage stage() { return stage; }
    void start() { stage = Stage.LOADING; }
    void response(int code) {
        if (stage.problem || code < 400 || code > 599) return;
        switch (code) {
            case 401: stage = Stage.SIGN_IN; break;
            case 403: stage = Stage.LIMITED; break;
            case 404: case 410: stage = Stage.ADDRESS; break;
            case 429: stage = Stage.WAIT; break;
            default: stage = Stage.SERVICE; break;
        }
    }
    void fail(boolean certificate) {
        if (stage != Stage.CERTIFICATE) stage = certificate ? Stage.CERTIFICATE : Stage.NETWORK;
    }
    void readFailed() { if (stage == Stage.READING) stage = Stage.READ_FAILED; }
    void loginRequired() { if (stage == Stage.READING) stage = Stage.SIGN_IN; }

    boolean checkedLanding(int status) {
        if (stage != Stage.LOADING) return false;
        if (status == 200) return finish(true);
        if (status >= 400 && status <= 599) response(status);
        else fail(false);
        return false;
    }

    boolean finish(boolean trustedLanding) {
        if (stage != Stage.LOADING) return false;
        stage = trustedLanding ? Stage.READING : Stage.SIGN_IN;
        return trustedLanding;
    }
}
