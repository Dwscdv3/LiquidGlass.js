"""Read-only Windows 11 display diagnostics. Does not change any display setting."""
from ctypes import Structure, byref, c_uint32 as U, c_int32 as I, c_wchar, windll
import json

class Id(Structure):
    _fields_ = [('low',U),('high',I),('id',U)]

class Path(Structure):
    _fields_ = [('source',Id),('srcFlags',U*2),('target',Id),('targetFlags',U*9),('flags',U)]

def query():
    api = windll.user32
    paths, modes = U(), U()
    assert api.GetDisplayConfigBufferSizes(2, byref(paths), byref(modes)) == 0
    data = (Path * paths.value)()
    mode_buffer = (U * (16*modes.value))()
    err = api.QueryDisplayConfig(2,byref(paths),data,byref(modes),mode_buffer,None)
    if err:
        raise OSError(err, 'QueryDisplayConfig')

    def info(kind, ident, size):
        buf = (U*(5+size))(kind,20+4*size,ident.low,ident.high,ident.id)
        return None if api.DisplayConfigGetDeviceInfo(buf) else buf

    for path in data[:paths.value]:
        name = info(1,path.source,16)
        device = (c_wchar*32).from_buffer(name,20).value if name else ''
        # Primary display has origin (0,0) in its source mode.
        offset = path.srcFlags[0]*16
        primary = tuple(mode_buffer[offset+7:offset+9]) == (0,0)
        hdr = info(15,path.target,4)
        white = info(11,path.target,1)
        yield dict(device=device,primary=primary,
                   supportsHDR=bool(hdr[5]&16) if hdr else None,
                   userEnabled=bool(hdr[5]&32) if hdr else None,
                   mode=['SDR','WCG','HDR'][hdr[8]] if hdr else None,
                   bits=hdr[7] if hdr else None,
                   whiteNits=round(white[5]*.08,2) if white else None)
if __name__ == '__main__':
    print(json.dumps(list(query()),indent=2))
