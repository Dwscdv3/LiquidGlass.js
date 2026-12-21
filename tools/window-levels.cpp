// Windows 11 only. Measure our nonce-titled window, identified by its
// registration bars, row patches or fixed four-button fixture.
// Report numeric values only. No desktop capture and no image files.
#define NOMINMAX
#include <windows.h>
#include <d3d11.h>
#include <DirectXPackedVector.h>
#include <winrt/Windows.Foundation.h>
#include <winrt/Windows.Graphics.Capture.h>
#include <winrt/Windows.Graphics.DirectX.Direct3D11.h>
#include <windows.graphics.directx.direct3d11.interop.h>
#include <windows.graphics.capture.interop.h>
#include <iostream>
#include <string>
#include <vector>
#include <algorithm>
#include <cmath>
#include <stdexcept>
#pragma comment(lib, "windowsapp.lib")
#pragma comment(lib, "d3d11.lib")
#pragma comment(lib, "user32.lib")

using namespace winrt;
using namespace winrt::Windows::Graphics;
using namespace winrt::Windows::Graphics::Capture;
using namespace winrt::Windows::Graphics::DirectX;
using namespace winrt::Windows::Graphics::DirectX::Direct3D11;
using ::DirectX::PackedVector::XMConvertHalfToFloat;

struct TestWindow { std::wstring prefix; HWND handle{}; };
BOOL CALLBACK matchTest(HWND hwnd, LPARAM ptr) {
    auto& test = *reinterpret_cast<TestWindow*>(ptr);
    wchar_t title[512];
    if (!IsWindowVisible(hwnd) || !GetWindowTextW(hwnd, title, 512)) return TRUE;
    if (std::wstring_view(title).substr(0, test.prefix.size()) != test.prefix) return TRUE;
    test.handle = hwnd;
    return FALSE;
}

// Require the exact 3x four-cell fixture. Read only its narrow band and
// publish one maximum per sector or column, never an image. Positions and
// distances match phone-hdr.py (the UI above the window can change height).
void crests(ID3D11Device* device, ID3D11DeviceContext* ctx, ID3D11Texture2D* texture,
            UINT x, UINT y, float reference) {
    D3D11_TEXTURE2D_DESC desc{};
    texture->GetDesc(&desc);
    if (x < 48 || x + 1824 + 24 > desc.Width || y < 110 || y + 110 > desc.Height ||
        !(reference > .4f && reference < 12.f)) throw std::runtime_error("Invalid crest area");
    desc.Width = 1824 + 48;
    desc.Height = 220;
    desc.Usage = D3D11_USAGE_STAGING;
    desc.BindFlags = desc.MiscFlags = 0;
    desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    com_ptr<ID3D11Texture2D> band;
    check_hresult(device->CreateTexture2D(&desc, nullptr, band.put()));
    D3D11_BOX box{x-24,y-110,0,x+1824+24,y+110,1};
    ctx->CopySubresourceRegion(band.get(), 0,0,0,0,texture,0,&box);
    D3D11_MAPPED_SUBRESOURCE map{};
    check_hresult(ctx->Map(band.get(),0,D3D11_MAP_READ,0,&map));
    auto c = [&](int i, int j, int channel) {
        auto row = static_cast<unsigned char*>(map.pData)+j*map.RowPitch;
        return XMConvertHalfToFloat(reinterpret_cast<unsigned short*>(row)[(24+i)*4+channel]);
    };
    auto mark = [&](int j) {
        return c(-12,j,0)>.4 && c(-12,j,1)<.2 && c(-12,j,2)>.4 &&
               c(1836,j,0)<.2 && c(1836,j,1)>.4 && c(1836,j,2)<.2;
    };
    int a=110, b=110;
    while(a>0 && mark(a-1)) --a;
    while(b<220 && mark(b)) ++b;
    if (b-a!=24 || std::abs((a+b)/2-110)>6) throw std::runtime_error("Crest row registration failed");
    const int cy=(a+b)/2;
    std::vector<std::vector<float>> results;
    // Two circles and the two straight sides of each of two capsules.
    for (int k=0; k<6; ++k) {
        const bool ring=k<2;
        const int n=ring?104:110;
        const int cx=228+456*(ring?k:1+k/2);
        std::vector<double> radius(n);
        std::vector<float> peak(n);
        const int half=ring?104:55;
        for(int pass=0;pass<2;pass++) {
            for(int j=-104;j<104;j++) {
                if(!ring && ((j<0)!=(k%2==0))) continue;
                for(int i=-half;i<half;i++) {
                    const double dx=i+.5,dy=j+.5;
                    const int idx=ring?int(std::fmod(std::atan2(dx,-dy)/6.283185307179586+1.,1.)*n):i+half;
                    const double d=ring?std::hypot(dx,dy):std::abs(dy);
                    float L=(.2126f*c(cx+i,cy+j,0)+.7152f*c(cx+i,cy+j,1)+.0722f*c(cx+i,cy+j,2))*100/reference;
                    if(pass==0) {
                        if(L>.65f) radius[idx]=std::max(radius[idx],d);
                    } else if(d<=radius[idx] && d>radius[idx]-4) {
                        peak[idx]=std::max(peak[idx],L);
                    }
                }
            }
        }
        for(double r:radius)if(r<60||r>96)throw std::runtime_error("Missing control or unexpected silhouette");
        results.push_back(std::move(peak));
    }
    ctx->Unmap(band.get(),0);
    std::cout << "{\"ref\":" << reference << ",\"profiles\":[";
    for(int k=0;k<6;k++) {
        std::cout<<(k?",[":"[");
        for(size_t i=0;i<results[k].size();i++)std::cout<<(i?",":"")<<results[k][i];
        std::cout<<"]";
    }
    std::cout << "]}\n";
}

// Convert compositor QPC timestamps to the test page's UTC milliseconds.
static long long captureEpoch() {
    LARGE_INTEGER freq{}, epoch{};
    QueryPerformanceFrequency(&freq);
    QueryPerformanceCounter(&epoch);
    FILETIME ft; GetSystemTimePreciseAsFileTime(&ft);
    ULARGE_INTEGER stamp{ft.dwLowDateTime,ft.dwHighDateTime};
    return (stamp.QuadPart-116444736000000000ULL)-
        static_cast<long long>(epoch.QuadPart*(10000000.0/freq.QuadPart));
}

// Report only stripe phase and contrast. Sample eight periods along the
// long straight edge or two along the short one, away from the corners.
template<class Channel>
static void measureAxes(const Channel& channel, int x, int y, bool columns, double white) {
    const int radius=columns ? 201 : 84, span=columns ? 24 : 96;
    constexpr double k=6.283185307179586 / 24;
    std::cout<<"[";
    for(int line=-radius;line<=radius;++line) {
        double a=0, b=0;
        for(int i=-span;i<span;++i) {
            const auto g=channel(x+(columns?line:i),y+(columns?i:line),1)/white;
            a+=g*std::cos(k*(i+.5));
            b+=g*std::sin(k*(i+.5));
        }
        if(line>-radius) std::cout<<",";
        std::cout<<"["<<std::atan2(b,a)/k<<","<<std::hypot(a,b)/span<<"]";
    }
    std::cout<<"]"<<std::endl;
}

// Track the same glass in successive compositor frames. The local fixture
// puts 3 six-pixel reference bars just left of the button. They register
// the page inside the window without assuming a particular caption height.
// A single live control or a small patch of a menu. Calibrate every sample
// to the white part of its independent top-layer registration strip. Strip
// pixels and the browser chrome are never included in the measurements.
template<class F>
static void measurePatch(F channel, int px, int py, int w, int h, float ref) {
    if (!(ref > .1f)) throw std::runtime_error("Invalid reference white");
    std::vector<double> levels;
    double edge=0, centre=0, sum=0;
    int above=0;
    const double radius=.5*std::min(w,h);
    for(int y=0; y<h; ++y) for(int x=0; x<w; ++x) {
        const auto dx=std::max(0.,std::abs(x+.5-.5*w)-(.5*w-radius));
        const auto dy=std::max(0.,std::abs(y+.5-.5*h)-(.5*h-radius));
        const auto distance=radius-std::hypot(dx,dy);
        if(distance<-.25) continue;
        const auto c=[&](int k){return channel(px-w/2+x,py-h/2+y,k);};
        const double value=(.2126*c(0)+.7152*c(1)+.0722*c(2))*100/ref;
        if (distance<2.2) edge=std::max(edge,value);
        if (distance>4.) centre=std::max(centre,value);
        if (value>102.) ++above;
        levels.push_back(value);
        sum+=value;
    }
    std::sort(levels.begin(),levels.end());
    std::cout<<"{\"peak\":"<<levels.back()<<",\"p99\":"<<levels[size_t(.99*levels.size())]
             <<",\"rim\":"<<edge<<",\"interior\":"<<centre<<",\"mean\":"<<sum/levels.size()
             <<",\"extended\":"<<above<<",\"n\":"<<levels.size()<<",\"white\":"<<ref<<"}"<<std::endl;
}

static int sequence(Direct3D11CaptureFramePool& pool, ID3D11Device* d3d,
                    ID3D11DeviceContext* ctx, wchar_t** argv) {
    const bool patch=!wcscmp(argv[2],L"patch");
    const bool axes=!patch && wcscmp(argv[2],L"sequence")!=0;
    const int bw=patch?_wtoi(argv[7]):0,bh=patch?_wtoi(argv[8]):0;
    const int w=_wtoi(argv[3]), h=_wtoi(argv[4]), cx=_wtoi(argv[5]), cy=_wtoi(argv[6]), radius=axes?0:_wtoi(argv[7]);
    if (patch) {
        if(w<600||w>8192||h<330||h>8192||bw<12||bw>400||bh<12||bh>160||
           cx<bw/2+14||cx>w-(bw+1)/2-14||cy<bh/2+36||cy>h-(bh+1)/2-18)
            throw std::runtime_error("Expected a registered gallery control");
    } else if(axes) {
        if(w<600||h<330||cx<240||cx>w-240||cy<120||cy>h-120)
            throw std::runtime_error("Expected a 1x refraction fixture");
    } else
    if(w<600||h<330||cx<132||cx>w-62||cy<44||cy>h-185||radius<12||radius>25)
        throw std::runtime_error("Expected a 1x Notes fixture");
    const ULONGLONG start = GetTickCount64();
    const auto delta=captureEpoch();
    com_ptr<ID3D11Texture2D> staging;
    int frames=0;
    while(GetTickCount64()-start<45000) {
        auto frame=pool.TryGetNextFrame();
        if(!frame) { Sleep(1); continue; }
        auto access=frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
        com_ptr<ID3D11Texture2D> texture;
        check_hresult(access->GetInterface(IID_PPV_ARGS(texture.put())));
        D3D11_TEXTURE2D_DESC desc{}; texture->GetDesc(&desc);
        if(int(desc.Width)<w||int(desc.Width)>w+60||int(desc.Height)<h||int(desc.Height)>h+350)
            throw std::runtime_error("Unexpected test window bounds");
        // Limit readback to the registered glass and calibration patches.
        const UINT x=cx+(desc.Width-w)/2-(patch?bw/2+14:axes?236:100);
        const UINT y=cy+(desc.Height-h)-(patch?bh/2+36:axes?116:radius+30);
        desc.Width=patch?bw+28:axes?472:160;
        desc.Height=patch?bh+54:axes?232:radius*2+166;
        if(!staging) {
            desc.Usage=D3D11_USAGE_STAGING; desc.BindFlags=desc.MiscFlags=0;
            desc.CPUAccessFlags=D3D11_CPU_ACCESS_READ;
            check_hresult(d3d->CreateTexture2D(&desc,nullptr,staging.put()));
        }
        D3D11_BOX box{x,y,0,x+desc.Width,y+desc.Height,1};
        ctx->CopySubresourceRegion(staging.get(),0,0,0,0,texture.get(),0,&box);
        D3D11_MAPPED_SUBRESOURCE map{};
        check_hresult(ctx->Map(staging.get(),0,D3D11_MAP_READ,0,&map));
        const auto channel=[&](int i,int j,int c) {
            auto row=static_cast<unsigned char*>(map.pData)+j*map.RowPitch;
            return XMConvertHalfToFloat(reinterpret_cast<unsigned short*>(row)[i*4+c]);
        };
        int left=-1,top=-1;
        const int marker=patch?18:axes?113:radius+22;
        for(int j=marker-16; j<=marker+16 && left<0;j++)
        for(int i=patch?bw/2:8;i<(patch?bw/2+11:42);i++) {
            if(channel(i,j,0)>.4 && channel(i,j,1)<.15 && channel(i,j,2)>.4 &&
                channel(i+6,j,0)<.15 && channel(i+6,j,1)>.4 && channel(i+6,j,2)<.15 &&
                channel(i+12,j,0)>.4 && channel(i+12,j,1)>.4 && channel(i+12,j,2)>.4) {
                left=i;top=j;break;
            }
        }
        if(left>=0) {
            const float ref=channel(left+14,top+2,1);
            if(patch) {
                measurePatch(channel,left+9,top+18+bh/2,bw,bh,ref);
                ctx->Unmap(staging.get(),0);
                frame.Close();
                return 0;
            }
            if(axes) {
                measureAxes(channel,left+212,top+3,!wcscmp(argv[2],L"columns"),ref);
                ctx->Unmap(staging.get(),0);
                frame.Close();
                return 0;
            }
            const int px=left+76,py=top+3;
            int count=0,lit=0,ink=0;
            double material=0,rim=0,symbol=0;
            for(int j=-radius-2;j<radius+2;++j) for(int i=-radius-2;i<radius+2;++i) {
                const double d=std::hypot(i+.5,j+.5)/radius;
                if(d>1.06) continue;
                const auto c=[&](int k){return channel(px+i,py+j,k)/ref;};
                const double value=.2126*c(0)+.7152*c(1)+.0722*c(2);
                if(d<.9) {
                    ++count;
                    if(value>.0045) ++lit;
                    material+=std::min(.04,value);
                    if(value>.15) ++ink;
                    symbol+=std::max(0.,value-.06)/.94;
                }
                if(d>.89) rim=std::max(rim,value);
            }
            auto time=(delta+frame.SystemRelativeTime().count())/10000;
            std::cout<<"["<<time<<","<<double(lit)/count<<","<<material/count<<","<<rim<<","<<ink<<","<<symbol;
            // Track text-free patches at the far end of all commands.
            for(int offset : {6,64,100}) {
                double v=0;
                int x0=px-int(std::round(42.*radius/22));
                int y0=py+int(std::round(offset*radius/22.));
                for(int j=y0-3;j<=y0+3;++j)
                    for(int i=x0-6;i<=x0+6;++i)
                        v+=(.2126*channel(i,j,0)+.7152*channel(i,j,1)+.0722*channel(i,j,2))/ref;
                std::cout<<","<<v/91;
            }
            std::cout<<"]"<<std::endl;
            ++frames;
        }
        ctx->Unmap(staging.get(),0);
        frame.Close();
        if(!frames && GetTickCount64()-start>2800) throw std::runtime_error("Missing registration marks");
    }
    return frames ? 0 : 3;
}

int wmain(int argc, wchar_t** argv) try {
    const bool monitor=(argc==9 && !wcscmp(argv[2],L"patch")) ||
        (argc==8 && !wcscmp(argv[2],L"sequence")) ||
        (argc==7 && (!wcscmp(argv[2],L"rows")||!wcscmp(argv[2],L"columns")));
    if ((!monitor && argc != 3 && argc != 4) || wcslen(argv[1]) != 32) return 1;
    const bool peaks = argc==4 && !wcscmp(argv[3],L"peaks");
    const bool contour = argc==4 && !wcscmp(argv[3],L"crests");
    const bool stream = argc==4 && !wcscmp(argv[3],L"ink");
    const bool rgb = stream || (argc==4 && !wcscmp(argv[3],L"rgb"));
    int count = _wtoi(argv[2]);
    if (!monitor && (count < 2 || count > 50)) return 1;
    init_apartment();
    TestWindow test{std::wstring(L"LiquidGlass-HDR-") + argv[1]};
    EnumWindows(matchTest, reinterpret_cast<LPARAM>(&test));
    if (!test.handle) { std::cerr << "No matching test window"; return 2; }
    auto factory = get_activation_factory<GraphicsCaptureItem, IGraphicsCaptureItemInterop>();
    GraphicsCaptureItem item{nullptr};
    check_hresult(factory->CreateForWindow(test.handle, guid_of<GraphicsCaptureItem>(), put_abi(item)));
    com_ptr<ID3D11Device> d3d;
    com_ptr<ID3D11DeviceContext> ctx;
    check_hresult(D3D11CreateDevice(nullptr, D3D_DRIVER_TYPE_HARDWARE, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT,
        nullptr, 0, D3D11_SDK_VERSION, d3d.put(), nullptr, ctx.put()));
    com_ptr<::IInspectable> object;
    check_hresult(CreateDirect3D11DeviceFromDXGIDevice(d3d.as<IDXGIDevice>().get(), object.put()));
    auto pool = Direct3D11CaptureFramePool::CreateFreeThreaded(object.as<IDirect3DDevice>(),
        DirectXPixelFormat::R16G16B16A16Float, 2, item.Size());
    auto session = pool.CreateCaptureSession(item);
    session.IsCursorCaptureEnabled(false);
    session.StartCapture();
    if(monitor) {
        const int result=sequence(pool,d3d.get(),ctx.get(),argv);
        session.Close();pool.Close();return result;
    }
    // Warm up the row probe before a short contact. Only the fixed
    // registration grid of the nonce-titled test window is read.
    const auto delta=stream?captureEpoch():0;
    const auto start=GetTickCount64();
    do {
        Direct3D11CaptureFrame frame{nullptr};
        for (int i=0; i<150 && !frame; ++i) { Sleep(20); frame = pool.TryGetNextFrame(); }
        if (!frame) { std::cerr << "Frame timeout"; return 3; }
        auto access = frame.Surface().as<::Windows::Graphics::DirectX::Direct3D11::IDirect3DDxgiInterfaceAccess>();
        com_ptr<ID3D11Texture2D> texture;
        check_hresult(access->GetInterface(IID_PPV_ARGS(texture.put())));
        D3D11_TEXTURE2D_DESC desc{};
        texture->GetDesc(&desc);
        UINT y = desc.Height * 3 / 5;
        desc.Height = 1;
        desc.Usage = D3D11_USAGE_STAGING;
        desc.BindFlags = desc.MiscFlags = 0;
        desc.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
        com_ptr<ID3D11Texture2D> row;
        check_hresult(d3d->CreateTexture2D(&desc, nullptr, row.put()));
        D3D11_BOX box{0,y,0,desc.Width,y+1,1};
        ctx->CopySubresourceRegion(row.get(), 0,0,0,0,texture.get(),0,&box);
        D3D11_MAPPED_SUBRESOURCE map{};
        check_hresult(ctx->Map(row.get(),0,D3D11_MAP_READ,0,&map));
        auto channel = [&](int x,int c) {return XMConvertHalfToFloat(static_cast<unsigned short*>(map.pData)[x*4+c]);};
        // Only our fixture has both registration strips, magenta on left and green on right.
        int first=-1,last=-1, width=int(desc.Width);
        for(int i=0; i<width/(contour?4:8); i++){
            if(channel(i,0)>.4 && channel(i,1)<.2 && channel(i,2)>.4) first=i+1;
            int j=width-1-i;
            if(channel(j,1)>.4 && channel(j,0)<.2 && channel(j,2)<.2) last=j;
        }
        if(first<0 || last<0) { std::cerr << "Test registration strips missing"; return 4; }
        if (contour) {
            if(count!=4 || last-first!=1824 || first<48) {
                std::cerr << "Expected exactly four 456-pixel cells, found " << last-first;
                return 6;
            }
            const float ref=channel(first-36,1);
            ctx->Unmap(row.get(),0);
            crests(d3d.get(), ctx.get(), texture.get(), unsigned(first), y, ref);
            frame.Close(); session.Close(); pool.Close();
            return 0;
        }
        if(stream) std::cout << "[" << (delta+frame.SystemRelativeTime().count())/10000 << ",";
        std::cout << "[";
        for(int i=0; i<count; ++i) {
            int x = first + int((i+.5)*(last-first)/count);
            if(rgb) {
                std::cout << (i?",[":"[");
                for(int c=0;c<3;c++) {
                    float value=0;
                    for(int j=x-2;j<=x+2;++j)value+=channel(j,c)/5;
                    std::cout << (c?",":"") << value;
                }
                std::cout << "]";
                continue;
            }
            float v = 0;
            if (peaks) {
                int halfCell = (last-first)/(2*count)-3;
                for(int j=x-halfCell; j<=x+halfCell; ++j) v=std::max(v,channel(j,1));
            } else {
                for(int j=x-2; j<=x+2; ++j) v+=channel(j,1)/5;
            }
            std::cout << (i?",":"") << v;
        }
        std::cout << (stream ? "]]" : "]") << std::endl;
        ctx->Unmap(row.get(),0);
        frame.Close();
    } while(stream && GetTickCount64()-start<20000);
    session.Close(); pool.Close();
    return 0;
} catch (hresult_error const& err) {
    std::wcerr << err.message().c_str();
    return 5;
} catch (std::exception const& e) {
    std::cerr << e.what() << "\n";
    return 7;
}
