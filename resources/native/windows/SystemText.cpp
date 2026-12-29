// Read a single BGRA frame from stdin. No clipboard, temporary images or network.
#include <windows.h>
#include <ole2.h>
#include <UIAutomation.h>
#include <winrt/base.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Foundation.Collections.h>
#include <winrt/Windows.Globalization.h>
#include <winrt/Windows.Graphics.Imaging.h>
#include <winrt/Windows.Media.Ocr.h>
#include <winrt/Windows.Data.Json.h>
#include <winrt/Windows.Storage.Streams.h>
#include <algorithm>
#include <cstdlib>
#include <fcntl.h>
#include <io.h>
#include <iostream>
#include <string>
#include <vector>

#include "SelectedText.h"
#include "EditSession.h"

using namespace winrt;
using namespace Windows::Data::Json;
using namespace Windows::Media::Ocr;
using namespace Windows::Graphics::Imaging;
using namespace Windows::Globalization;

static void number(JsonObject& obj, const wchar_t* name, double value) {
    obj.Insert(name, JsonValue::CreateNumberValue(value));
}

int main(int argc, char** argv) {
    try {
        if (argc==3 && std::string(argv[1])=="--edit-selection") return edit_session::run(static_cast<DWORD>(std::strtoul(argv[2],nullptr,10))) ? 0:6;
        init_apartment(apartment_type::multi_threaded);
        if (argc >= 2 && std::string(argv[1]) == "--selected-text") return selectionAtCursor(argc,argv);
        auto available = OcrEngine::AvailableRecognizerLanguages();
        if (argc == 2 && std::string(argv[1]) == "--languages") {
            JsonArray tags;
            for (auto const& lang : available) tags.Append(JsonValue::CreateStringValue(lang.LanguageTag()));
            std::cout << to_string(tags.Stringify());
            return 0;
        }
        if (argc != 4) return 2;
        const int w = std::atoi(argv[1]);
        const int h = std::atoi(argv[2]);
        const auto limit = static_cast<int>(std::min<uint32_t>(OcrEngine::MaxImageDimension(),4096U));
        if (w < 1 || h < 1 || w > limit || h > limit) return 2;
        OcrEngine engine{nullptr};
        std::string requested(argv[3]);
        if (requested == "auto") {
            engine = OcrEngine::TryCreateFromUserProfileLanguages();
        } else {
            for (auto const& lang : available) {
                auto name = to_string(lang.LanguageTag());
                if (name == requested || name.rfind(requested + "-",0) == 0) {
                    engine = OcrEngine::TryCreateFromLanguage(lang);
                    if (engine) break;
                }
            }
        }
        if (!engine) return 3;
        _setmode(_fileno(stdin),_O_BINARY);
        std::vector<uint8_t> pixels(static_cast<size_t>(w)*static_cast<size_t>(h)*4U);
        std::cin.read(reinterpret_cast<char*>(pixels.data()),static_cast<std::streamsize>(pixels.size()));
        if (std::cin.gcount()!=static_cast<std::streamsize>(pixels.size())) return 4;
        Windows::Storage::Streams::DataWriter writer;
        writer.WriteBytes(pixels);
        SoftwareBitmap bitmap(BitmapPixelFormat::Bgra8,w,h,BitmapAlphaMode::Ignore);
        bitmap.CopyFromBuffer(writer.DetachBuffer());
        const auto result=engine.RecognizeAsync(bitmap).get();
        JsonArray lines;
        for(auto const& line: result.Lines()) {
            float left=static_cast<float>(w), top=static_cast<float>(h), right=0, bottom=0;
            for(auto const& word:line.Words()){
                const auto rect=word.BoundingRect();
                left=std::min(left,rect.X); top=std::min(top,rect.Y);
                right=std::max(right,rect.X+rect.Width);
                bottom=std::max(bottom,rect.Y+rect.Height);
            }
            if(right<=left || bottom<=top || line.Text().empty()) continue;
            JsonObject row;
            row.Insert(L"text",JsonValue::CreateStringValue(line.Text()));
            number(row,L"x",left/w); number(row,L"y",top/h);
            number(row,L"w",(right-left)/w); number(row,L"h",(bottom-top)/h);
            lines.Append(row);
        }
        std::cout << to_string(lines.Stringify());
        return 0;
    } catch (...) {return 5;}
}
