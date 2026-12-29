#pragma once
#include <wincrypt.h>
#pragma comment(lib, "crypt32.lib")

// One short-lived, private pipe for one selection. The only output at this
// boundary is a status code. No clipboard, typing automation or file storage.
namespace edit_session {
struct Field {
    HWND root = nullptr, edit = nullptr;
    DWORD pid = 0, tid = 0, client = 0;

    bool valid(bool initial=false) const {
        DWORD owner = 0;
        if (!root || !tid || !edit || !pid || pid == client ||
            GetWindowThreadProcessId(edit,&owner) != tid || owner != pid ||
            GetAncestor(edit, GA_ROOT) != root || !IsWindowVisible(edit) || !IsWindowEnabled(edit) ||
            !IsWindowUnicode(edit) || IsIconic(root)) return false;
        HWND active = GetForegroundWindow();
        DWORD current = 0;
        if (!active || !GetWindowThreadProcessId(active,&current)) return false;
        if (active != root && (initial || current != client)) return false;
        GUITHREADINFO gui{sizeof(gui)};
        if (!GetGUIThreadInfo(tid,&gui) || gui.hwndFocus != edit) return false;
        wchar_t name[64]{};
        if (GetClassNameW(edit,name,64)!=4 || _wcsicmp(name,L"Edit")!=0) return false;
        return !(GetWindowLongPtrW(edit,GWL_STYLE)&(ES_PASSWORD|ES_READONLY|ES_NUMBER|ES_LOWERCASE|ES_UPPERCASE|ES_OEMCONVERT));
    }
    bool send(UINT message, WPARAM w, LPARAM l, DWORD_PTR& ret) const {
        return SendMessageTimeoutW(edit,message,w,l,SMTO_ABORTIFHUNG|SMTO_ERRORONEXIT|SMTO_BLOCK,420,&ret)!=0;
    }
    bool range(size_t& start, size_t& end) const {
        DWORD_PTR sel=0;
        if(!send(EM_GETSEL,0,0,sel) || static_cast<DWORD>(sel)==0xffffffff) return false;
        start=LOWORD(sel);
        end=HIWORD(sel);
        return end>=start && end<=64000;
    }
    bool snapshot(std::wstring& value,size_t& start,size_t& end) const {
        if(!valid()) return false;
        DWORD_PTR length=0,count=0;
        if(!send(WM_GETTEXTLENGTH,0,0,length) || length>64000) return false;
        std::vector<wchar_t> buf(length+1);
        if(!send(WM_GETTEXT,length+1,reinterpret_cast<LPARAM>(buf.data()),count) || count!=length) return false;
        if(!range(start,end) || end>length) return false;
        value.assign(buf.data(),length);
        return valid();
    }
};

inline bool readPart(std::wstring& text) {
    std::string line;
    if(!std::getline(std::cin,line) || line.empty() || line.size()>196608)return false;
    DWORD length=0;
    if(!CryptStringToBinaryA(line.data(),static_cast<DWORD>(line.size()),CRYPT_STRING_BASE64,nullptr,&length,nullptr,nullptr)
       || length==0 || length>144000)return false;
    std::vector<BYTE> bytes(length);
    if(!CryptStringToBinaryA(line.data(),static_cast<DWORD>(line.size()),CRYPT_STRING_BASE64,bytes.data(),&length,nullptr,nullptr))return false;
    const char* data = reinterpret_cast<const char*>(bytes.data());
    int chars=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,data,static_cast<int>(length),nullptr,0);
    if(chars<=0 || chars>48000)return false;
    text.resize(chars);
    return MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,data,static_cast<int>(length),text.data(),chars)==chars &&
           text.find(L'\0')==std::wstring::npos;
}

inline bool run(DWORD parent) {
    Field field;
    field.root=GetForegroundWindow();
    field.client=parent;
    field.tid=GetWindowThreadProcessId(field.root,&field.pid);
    GUITHREADINFO gui{sizeof(gui)};
    if(!parent || !field.tid || !GetGUIThreadInfo(field.tid,&gui))return false;
    field.edit=gui.hwndFocus;
    size_t start=0,end=0;
    if(!field.valid(true)||!field.range(start,end)||start==end)return false;
    std::wstring expected,prior,after,updated,replacement;
    size_t a=0,b=0;
    // Wait until the user explicitly chooses Polish before reading the value.
    if(!readPart(expected)||!field.snapshot(prior,a,b)||a!=start||b!=end||
        prior.substr(a,b-a)!=expected)return false;
    std::cout<<"ready"<<std::endl;
    if(!readPart(replacement)||replacement==expected)return false;
    if(replacement.find_first_of(L"\r\n")!=std::wstring::npos) {
        if(!(GetWindowLongPtrW(field.edit,GWL_STYLE)&ES_MULTILINE))return false;
        for(size_t i=0;i<replacement.size();++i) {
            if(replacement[i]==L'\r'&&(i+1>=replacement.size()||replacement[i+1]!=L'\n'))return false;
            if(replacement[i]==L'\n'&&(i==0||replacement[i-1]!=L'\r'))return false;
        }
    }
    after=prior;
    after.replace(start,end-start,replacement);
    DWORD_PTR limit=0,unused=0;
    if(after.size()>64000 || !field.send(EM_GETLIMITTEXT,0,0,limit) || after.size()>limit)return false;
    if(!field.snapshot(updated,a,b)||updated!=prior||a!=start||b!=end)return false;
    if(!field.send(EM_REPLACESEL,TRUE,reinterpret_cast<LPARAM>(replacement.c_str()),unused))return false;
    if(!field.snapshot(updated,a,b)||updated!=after)return false;
    const auto caretA=a,caretB=b;
    std::cout<<"applied"<<std::endl;
    std::string command;
    if(!std::getline(std::cin,command)||command!="undo")return false;
    if(!field.snapshot(updated,a,b)||updated!=after||a!=caretA||b!=caretB)return false;
    if(!field.send(EM_SETSEL,start,start+replacement.size(),unused))return false;
    if(!field.snapshot(updated,a,b)||updated!=after||a!=start||b!=start+replacement.size())return false;
    if(!field.send(EM_REPLACESEL,TRUE,reinterpret_cast<LPARAM>(expected.c_str()),unused))return false;
    if(!field.snapshot(updated,a,b)||updated!=prior)return false;
    std::cout<<"restored"<<std::endl;
    return true;
}
}
