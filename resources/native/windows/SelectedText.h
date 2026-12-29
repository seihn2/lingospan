// Optional manual lookup for controls that expose a UIA text selection at the
// pointer even when GetFocusedElement resolves to a different control.
// No global events, key simulation, document reads or clipboard access.
#pragma once
#include <UIAutomation.h>
#include <winrt/base.h>
#include <cwctype>
#include <string>
#include <string_view>

inline int selectionAtCursor(int argc, char** argv) {
    POINT position{};
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    // The triggering point is sampled in the parent at shortcut press.
    // By process startup the pointer may have moved to a different app.
    if (argc < 4) return 6;
    try {
        position.x = std::stol(argv[2]);
        position.y = std::stol(argv[3]);
    } catch (...) { return 6; }
    const HWND under = WindowFromPoint(position);
    DWORD pid = 0;
    if (!under || !GetWindowThreadProcessId(under, &pid) || !pid) return 6;

    winrt::handle proc{OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid)};
    if (!proc) return 6;
    std::wstring executable(32768, L'\0');
    DWORD count = static_cast<DWORD>(executable.size());
    if (!QueryFullProcessImageNameW(proc.get(), 0, executable.data(), &count)) return 6;
    executable.resize(count);
    executable = executable.substr(executable.find_last_of(L"\\/") + 1);
    std::wstring lower = executable;
    for (auto& ch : lower) ch = static_cast<wchar_t>(std::towlower(ch));
    for (int i=4; i<argc; ++i) {
        auto blocked = winrt::to_hstring(argv[i]);
        if (blocked.size() && lower.find(blocked.c_str()) != std::wstring::npos) return 6;
    }

    winrt::com_ptr<IUIAutomation> automation;
    if (FAILED(CoCreateInstance(CLSID_CUIAutomation, nullptr, CLSCTX_INPROC_SERVER,
        __uuidof(IUIAutomation), automation.put_void()))) return 6;
    winrt::com_ptr<IUIAutomationElement> element;
    if (FAILED(automation->ElementFromPoint(position,element.put())) || !element) return 6;

    // Only selections on the control directly under the pointer qualify.
    BOOL password = TRUE;
    int owner = 0;
    if (FAILED(element->get_CurrentIsPassword(&password)) || password ||
        FAILED(element->get_CurrentProcessId(&owner)) || static_cast<DWORD>(owner)!=pid) return 6;
    winrt::com_ptr<IUIAutomationTextPattern> pattern;
    if (FAILED(element->GetCurrentPatternAs(UIA_TextPatternId, __uuidof(IUIAutomationTextPattern),
        pattern.put_void())) || !pattern) return 6;
    winrt::com_ptr<IUIAutomationTextRangeArray> selections;
    if (FAILED(pattern->GetSelection(selections.put())) || !selections) return 6;
    int length = 0;
    if (FAILED(selections->get_Length(&length)) || length != 1) return 6;
    winrt::com_ptr<IUIAutomationTextRange> range;
    if (FAILED(selections->GetElement(0,range.put())) || !range) return 6;
    BSTR selected = nullptr;
    if (FAILED(range->GetText(48001,&selected)) || !selected) return 6;
    std::wstring text(selected,SysStringLen(selected));
    SysFreeString(selected);
    if (text.empty() || text.size() > 48000 || WindowFromPoint(position) != under) return 6;
    using namespace winrt::Windows::Data::Json;
    JsonObject row;
    row.Insert(L"programName", JsonValue::CreateStringValue(winrt::hstring{executable}));
    row.Insert(L"text",JsonValue::CreateStringValue(winrt::hstring{text}));
    std::cout << winrt::to_string(row.Stringify());
    return 0;
}
