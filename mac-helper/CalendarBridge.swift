import Foundation
import AppKit
import EventKit

var eventStore: EKEventStore?
func getStore() -> EKEventStore {
    if let store=eventStore {return store}
    let store=EKEventStore(); eventStore=store; return store
}
let authorize = CommandLine.arguments.contains("--authorize")
let selfTest = CommandLine.arguments.contains("--self-test")

func writeMessage(_ value: [String:Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject:value), data.count < 1_000_000 else { exit(1) }
    var length = UInt32(data.count).littleEndian
    FileHandle.standardOutput.write(Data(bytes:&length,count:4))
    FileHandle.standardOutput.write(data)
}
func finish(_ value: [String:Any]) { writeMessage(value); exit(0) }
func alert(_ title:String, _ message:String) {
    let app=NSApplication.shared
    app.activate(ignoringOtherApps:true)
    let a = NSAlert(); a.messageText=title; a.informativeText=message; a.addButton(withTitle:"好"); a.runModal()
}
func authorizeCalendar() {
    let store=getStore()
    let completion: @convention(block) (Bool, NSError?) -> Void = { granted,error in
        DispatchQueue.main.async {
            alert(granted ? "日历已连接" : "尚未获得日历权限", granted ? "回到 Quiet Desk，点击“连接 Mac 日历”。你的日程只在本机读取，助手不会修改或上传日历。" : "请到系统设置 → 隐私与安全性 → 日历，允许 Quiet Desk Calendar 访问，然后重试。")
            exit(granted ? 0 : 1)
        }
    }
    let selector = NSSelectorFromString("requestFullAccessToEventsWithCompletion:")
    if store.responds(to:selector) {
        typealias RequestFunction = @convention(c) (AnyObject, Selector, @convention(block) (Bool,NSError?) -> Void) -> Void
        let method = unsafeBitCast(store.method(for:selector), to:RequestFunction.self)
        method(store,selector,completion)
    } else {
        store.requestAccess(to:.event) { granted,error in completion(granted,error as NSError?) }
    }
}
func today() -> [String:Any] {
    guard EKEventStore.authorizationStatus(for:.event).rawValue == 3 else {
        return ["ok":false,"code":"permission_required","message":"请打开 Quiet Desk Calendar 并允许日历访问，再回到这里刷新。可在系统设置 → 隐私与安全性 → 日历中修改授权。"]
    }
    let store=getStore()
    let now=Date(), calendar=Calendar.current, start=calendar.startOfDay(for:now)
    guard let end=calendar.date(byAdding:.day,value:1,to:start) else { return ["ok":false,"message":"无法计算今天的日期"] }
    let calendars=store.calendars(for:.event)
    let formatter=ISO8601DateFormatter()
    let events=store.events(matching:store.predicateForEvents(withStart:start,end:end,calendars:calendars))
        .filter { $0.startDate < end && $0.endDate > start }
        .sorted { a,b in a.isAllDay != b.isAllDay ? a.isAllDay : a.startDate < b.startDate }
    func color(_ cal:EKCalendar)->String {
        guard let c=NSColor(cgColor:cal.cgColor)?.usingColorSpace(.deviceRGB) else {return "#a95337"}
        return String(format:"#%02x%02x%02x",Int(c.redComponent*255),Int(c.greenComponent*255),Int(c.blueComponent*255))
    }
    let result:[[String:Any]]=events.prefix(500).map { event in
        ["id":event.eventIdentifier ?? "", "title":String((event.title ?? "未命名日程").prefix(500)),
         "start":formatter.string(from:event.startDate),"end":formatter.string(from:event.endDate),
         "allDay":event.isAllDay,"location":String((event.location ?? "").prefix(500)),
         "calendarId":event.calendar.calendarIdentifier,"calendarTitle":event.calendar.title,"color":color(event.calendar)]
    }
    return ["ok":true,"events":result,"calendars":calendars.map { ["id":$0.calendarIdentifier,"title":$0.title] },
            "fetchedAt":formatter.string(from:now),"timeZone":TimeZone.current.identifier,"truncated":events.count>500]
}
func readExact(_ count:Int)->Data? {
    var result=Data()
    while result.count<count {
        let part=FileHandle.standardInput.readData(ofLength:count-result.count)
        if part.isEmpty {return nil}; result.append(part)
    }
    return result
}
if selfTest {
    finish(["ok":true,"protocol":1,"helper":"Quiet Desk Calendar","readOnly":true])
} else if CommandLine.arguments.contains("--manifest") {
    guard CommandLine.arguments.count == 3,
          CommandLine.arguments[2].range(of:"^[a-p]{32}$",options:.regularExpression) != nil else {exit(2)}
    let manifest: [String:Any] = ["name":"com.quietdesk.calendar","description":"Read today’s Mac calendar events for Quiet Desk",
        "path":URL(fileURLWithPath:CommandLine.arguments[0]).standardized.path,"type":"stdio",
        "allowed_origins":["chrome-extension://"+CommandLine.arguments[2]+"/"]]
    let data=try JSONSerialization.data(withJSONObject:manifest,options:[.prettyPrinted,.sortedKeys])
    FileHandle.standardOutput.write(data);exit(0)
} else if authorize || CommandLine.arguments.count == 1 {
    NSApplication.shared.setActivationPolicy(.accessory)
    DispatchQueue.main.async { authorizeCalendar() }
    NSApplication.shared.run()
} else {
    DispatchQueue.global().async {
        guard let header=readExact(4) else {exit(0)}
        let length=header.enumerated().reduce(UInt32(0)) { $0 | UInt32($1.element) << UInt32($1.offset*8) }
        guard length>0 && length<=4096, let data=readExact(Int(length)),
              let request=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],
              request["action"] as? String == "today" else {
            finish(["ok":false,"code":"invalid_request","message":"不支持的请求"]);return
        }
        DispatchQueue.main.async { finish(today()) }
    }
}
RunLoop.main.run()
