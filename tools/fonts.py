"""Rebuild the bundled OFL font from a pinned Google Fonts release. No network needed for subsetting."""
import argparse
import hashlib
from pathlib import Path
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
FULL = ROOT / "assets/NotoSansSC.woff2"
SOURCE = ROOT / ".cache/NotoSansSC.ttf"
SOURCE_HASH = "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da"
parser = argparse.ArgumentParser()
parser.add_argument("--full", action="store_true", help="Re-encode the verified upstream TTF as WOFF2")
parser.add_argument("--ui", type=Path, help="Additional HTML, CSS and JS directory for the integration subset")
args = parser.parse_args()
if args.full:
    if hashlib.sha256(SOURCE.read_bytes()).hexdigest() != SOURCE_HASH:
        raise SystemExit("Unexpected upstream revision. See FONTS.md")
    font = TTFont(SOURCE, recalcTimestamp=False)
    font.flavor = "woff2"
    font.save(FULL)
    print("Full face", len(font.getBestCmap()), FULL.stat().st_size, flush=True)
    font.close()

def sources(folder):
    return [p for p in folder.iterdir() if p.suffix in {".css", ".js", ".html"}]

files = [ROOT/"index.html", *sources(ROOT/"src"), *sources(ROOT/"demo")]
if args.ui:
    files.extend(sources(args.ui))
characters = set("".join(p.read_text(encoding="utf8") for p in files))
# A host site may use common editing or account actions absent from this demo.
characters.update(
    "复制粘贴剪切全选撤销重做恢复删除移到废纸篓移除取消另存为下载保存到文件"
    "粘贴并匹配格式更改名称新建文件夹创建编辑标记移动隐藏显示返回打开关闭退出"
    "分享转发收藏发布添加至资料库搜索查看最近使用经常访问记录应用程序照片视频"
    "上传导入导出所有项目更多操作快速预览属性详细信息排序筛选按标题日期大小类型"
    "账号账户登录登出用户主页设置中心偏好通知通用系统帮助支持关于反馈问题管理"
    "刷新重试网络异常无法连接正在加载请稍后完成确认继续确定已读未读收到消息发送"
    "下一步上一步前往重新开始表单填写输入密码邮箱手机号码地址收件人内容说明时间"
    "取消订阅仅限个人允许访问隐私与安全警告外观浅色深色自动跟随设备调整亮度声音"
    "菜单窗口标签页书签链接新建副本历史浏览器播放暂停上一首下一首音量静音循环"
    "常用按钮工具栏列表缩略图网格壁纸重置主页桌面默认自定义导航地图路线位置服务"
)
local = SOURCE.is_file() and hashlib.sha256(SOURCE.read_bytes()).hexdigest() == SOURCE_HASH
font = TTFont(SOURCE if local else FULL, recalcTimestamp=False)
codepoints = sorted({ord(c) for c in characters} | set(range(32,127)))
opts = subset.Options()
opts.name_IDs = ["*"]
opts.name_languages = ["*"]
opts.name_legacy = True
opts.recalc_timestamp = False
subsetter = subset.Subsetter(options=opts)
subsetter.populate(unicodes=codepoints)
subsetter.subset(font)
for tag in font["name"].names:
    if tag.nameID in (1,4,6,16,25):
        family="LGUISansSC" if tag.nameID in (6,25) else "LG UI Sans SC"
        tag.string=family.encode(tag.getEncoding())
dest = ROOT / ("assets/NotoSansSC-UI.woff2" if not args.ui else ".test-output/NotoSansSC-app.woff2")
dest.parent.mkdir(exist_ok=True)
font.flavor = "woff2"
font.save(dest)
print("Subset", len(font.getBestCmap()), dest.stat().st_size, dest.name)
font.close()
