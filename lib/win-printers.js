// Reads printer details from Windows (PowerShell). On other systems, or if it fails, the app falls back to names only.
const { execFile } = require('child_process');
const I = require('./printer-info');
const PS = `
$ErrorActionPreference='SilentlyContinue'
$pr = Get-CimInstance Win32_Printer | Select-Object Name,DriverName,PortName,PNPDeviceID,PrinterStatus,DetectedErrorState,WorkOffline
$pnp = Get-CimInstance Win32_PnPEntity | Where-Object { $_.PNPDeviceID -like 'USBPRINT*' -or $_.PNPDeviceID -like 'LPTENUM*' -or $_.PNPDeviceID -like 'USB\\VID*' } |
  Select-Object Name,Manufacturer,PNPDeviceID,HardwareID,CompatibleID,@{n='Parent';e={ (Get-PnpDeviceProperty -InstanceId $_.PNPDeviceID -KeyName 'DEVPKEY_Device_Parent').Data }}
@{ printers = @($pr); pnp = @($pnp) } | ConvertTo-Json -Depth 5 -Compress
`;
function collect() {
  return new Promise((res) => {
    if (process.platform !== 'win32') return res(null);
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS], { timeout: 20000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, out) => {
      if (err) return res(null);
      try { res(JSON.parse(out)); } catch (e) { res(null); }
    });
  });
}
const arr = (v) => (v == null ? [] : [].concat(v)).map(String);
// Join Electron's printer list with what Windows knows about the device behind each print queue.
function enrich(list, data) {
  const prs = (data && data.printers) || [], pnp = (data && data.pnp) || [];
  return list.map((ep) => {
    const wp = prs.find((x) => String(x.Name).toLowerCase() === String(ep.name).toLowerCase()) || null;
    let dev = wp && wp.PNPDeviceID ? pnp.find((d) => d.PNPDeviceID === wp.PNPDeviceID) : null;
    // USB001 / LPT1 queues: the device id of the printer ends with the port name
    if (!dev && wp && wp.PortName) dev = pnp.find((d) => /^(USBPRINT|LPTENUM)/i.test(d.PNPDeviceID) && String(d.PNPDeviceID).toUpperCase().endsWith(String(wp.PortName).toUpperCase()));
    const hardwareIds = dev ? [...arr(dev.HardwareID), ...arr(dev.CompatibleID), String(dev.PNPDeviceID)] : [];
    let usb = null;
    if (dev && dev.Parent) {
      const ids = I.usbIds(dev.Parent), node = pnp.find((d) => d.PNPDeviceID === dev.Parent);
      if (ids) usb = { ...ids, manufacturer: node && node.Manufacturer && !/standard/i.test(node.Manufacturer) ? node.Manufacturer : '', product: node ? node.Name || '' : '' };
    }
    const direct = hardwareIds.find((h) => /MFG:|MANUFACTURER:/i.test(h)) || '';   // if a real IEEE 1284 string is available, it is used first
    return { name: ep.name, displayName: ep.displayName, description: ep.description, isDefault: ep.isDefault, driver: wp ? wp.DriverName : '', port: wp ? wp.PortName : '', hardwareIds: hardwareIds.filter((h) => h !== direct), usb, ieee1284: direct, status: I.statusText(wp) };
  });
}
module.exports = { collect, enrich };
