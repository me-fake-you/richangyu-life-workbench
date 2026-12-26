package com.richangyu.lifeworkbench;

final class WorkbenchDeskPolicy {
    static final String ENDPOINT="/api/mobile-desk";
    private WorkbenchDeskPolicy(){}
    static boolean response(String url,String origin,String mime){
        return origin!=null && !origin.isEmpty() && origin.equals(WorkbenchClientPolicy.normalizeOrigin(origin))
            && (origin+ENDPOINT).equals(url) && mime!=null && "application/json".equalsIgnoreCase(mime.split(";",2)[0].trim());
    }
    static boolean receipt(String id,String received,String operation,String actual,String target,String state,String intent) {
        return WorkbenchTaskWritePolicy.requestId(id)&&id.equals(received)&&operation!=null&&operation.equals(actual)
            && WorkbenchContentPolicy.id(target) && ("applied".equals(state)||"cancelled".equals(state)
            ||("not-confirmed".equals(state)&&"status".equals(intent)));
    }
    static boolean validDate(String value){
        if(value==null||!value.matches("20[0-9]{2}-[0-9]{2}-[0-9]{2}"))return false;
        java.text.SimpleDateFormat f=new java.text.SimpleDateFormat("yyyy-MM-dd",java.util.Locale.ROOT);
        f.setLenient(false);
        try{f.parse(value);return true;}catch(Exception e){return false;}
    }
    static int cents(String value){
        if(value==null||!value.matches("(0|[1-9][0-9]{0,6})(\\.[0-9]{1,2})?"))return -1;
        try{return new java.math.BigDecimal(value).movePointRight(2).intValueExact();}catch(ArithmeticException e){return -1;}
    }
}
