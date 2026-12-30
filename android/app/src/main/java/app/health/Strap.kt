package app.health

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlertDialog
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import android.widget.ArrayAdapter
import org.json.JSONObject
import java.util.UUID

/**
 * The heart-rate strap over the phone's own Bluetooth: the standard Heart Rate service (0x180D),
 * so any strap works; built and tested around the Polar H9. Packets go to the page unchanged,
 * where the same parser as in Chrome reads them.
 */
@SuppressLint("MissingPermission")
@Suppress("DEPRECATION")   // the pre-Android 13 GATT calls are still needed down to Android 9
class Strap(private val a: MainActivity) {
    private val hrService = uuid(0x180D)
    private val hrMeasure = uuid(0x2A37)
    private val sensorLocation = uuid(0x2A38)
    private val batteryService = uuid(0x180F)
    private val batteryLevel = uuid(0x2A19)
    private val infoService = uuid(0x180A)
    private val modelNumber = uuid(0x2A24)
    private val firmware = uuid(0x2A26)
    private val cccd = uuid(0x2902)

    private var gatt: BluetoothGatt? = null
    private var device: BluetoothDevice? = null
    private var name = "Strap"
    private var scanning: ScanCallback? = null
    private var autoScan = false
    /** When the last packet came: a link that is up but silent is dropped and called back (watch()). */
    @Volatile private var heardAt = 0L
    private var picker: AlertDialog? = null
    private var userClosed = false
    private var connected = false
    /** Connected to the strap now (h9.js HR.conn), for the engine's strap-in-use rule. */
    val live get() = connected
    private var retries = 0
    // Once the strap has been connected, a drop is a strap that slipped or got dry mid-session: it is called back
    // straight away and then with a growing pause, for up to RECONNECT_MS, before the session is given up.
    private var wasOn = false
    private var dropAt = 0L
    private val reads = ArrayDeque<Pair<UUID, UUID>>()
    private val found = ArrayList<BluetoothDevice>()
    private val labels = ArrayList<String>()

    private fun uuid(short: Int) = UUID.fromString(String.format("%08x-0000-1000-8000-00805f9b34fb", short))
    private fun adapter() = (a.getSystemService(Context.BLUETOOTH_SERVICE) as BluetoothManager?)?.adapter
    private fun state(s: String, extra: JSONObject.() -> Unit = {}) = a.emit("ble", JSONObject().put("state", s).apply(extra).toString())
    private fun fail(msg: String) { stopScan(); state("error") { put("msg", msg) } }

    private fun needed() = if (Build.VERSION.SDK_INT >= 31) arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        else arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)

    /** Connects to the strap with this address if it is around; otherwise lets you choose from the straps in range. */
    fun connect(remembered: String?) {
        val missing = needed().filter { a.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }
        if (missing.isNotEmpty()) { a.askBluetooth(missing.toTypedArray()) { ok -> if (ok) connect(remembered) else fail("Bluetooth permission was not given.") }; return }
        val ad = adapter() ?: return fail("This phone has no Bluetooth.")
        if (!ad.isEnabled) { a.turnOnBluetooth { ok -> if (ok) connect(remembered) else fail("Bluetooth is off.") }; return }
        close()
        userClosed = false; retries = 0; wasOn = false; dropAt = 0L
        scan(remembered)
    }

    /**
     * Looks for the remembered strap without asking for anything: no permission prompt, no list, no error. It goes on
     * looking while the app is on screen (rest() ends it), because a strap wakes only once it is on skin, which is often
     * a minute after the app was opened.
     */
    fun auto(remembered: String) {
        if (gatt != null || device != null || scanning != null) return
        if (needed().any { a.checkSelfPermission(it) != PackageManager.PERMISSION_GRANTED }) return
        val scanner = adapter()?.takeIf { it.isEnabled }?.bluetoothLeScanner ?: return
        userClosed = false; retries = 0; wasOn = false; dropAt = 0L
        found.clear(); labels.clear()
        val cb = object : ScanCallback() {
            override fun onScanResult(type: Int, r: ScanResult) { if (r.device.address == remembered) pick(r.device) }
            override fun onScanFailed(code: Int) { if (scanning === this) scanning = null }
        }
        scanning = cb; autoScan = true
        try {
            scanner.startScan(listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(hrService)).build()),
                ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_BALANCED).build(), cb)
        } catch (e: Exception) { scanning = null; return }
        a.main.postDelayed({ if (scanning === cb) stopScan() }, AUTO_MS)
    }
    /** The app left the screen: a strap nobody asked for by hand is no longer looked for. */
    fun rest() { if (autoScan) stopScan() }

    private fun scan(remembered: String?) {
        val scanner = adapter()?.bluetoothLeScanner ?: return fail("Bluetooth is not ready. Try again.")
        found.clear(); labels.clear()
        state("scanning")
        val cb = object : ScanCallback() {
            override fun onScanResult(type: Int, r: ScanResult) {
                val dev = r.device
                if (found.any { it.address == dev.address }) return
                found += dev
                labels += (r.scanRecord?.deviceName ?: dev.name ?: "Heart-rate strap") + "  ·  " + (r.rssi + 100).coerceIn(0, 100) / 10 + " bars"
                if (dev.address == remembered) { pick(dev); return }
                a.main.post { (picker?.listView?.adapter as? ArrayAdapter<*>)?.notifyDataSetChanged() }
            }
            override fun onScanFailed(code: Int) { fail("Bluetooth scan failed ($code). Turn Bluetooth off and on, then try again.") }
        }
        scanning = cb
        scanner.startScan(listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(hrService)).build()),
            ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), cb)
        // The remembered strap usually answers within a second or two; otherwise show the choice.
        a.main.postDelayed({ if (scanning === cb && device == null) showPicker() }, if (remembered != null) 4000 else 1200)
        a.main.postDelayed({ if (scanning === cb && device == null && found.isEmpty()) { picker?.dismiss(); fail("No strap found. Wet the electrodes and wear it: it only wakes up on skin.") } }, 20000)
    }

    private fun showPicker() {
        val adapter = ArrayAdapter(a, android.R.layout.simple_list_item_1, labels)
        picker = AlertDialog.Builder(a)
            .setTitle("Choose your strap")
            .setAdapter(adapter) { _, i -> found.getOrNull(i)?.let { pick(it) } }
            .setNegativeButton("Cancel") { _, _ -> disconnect() }
            .setOnCancelListener { if (device == null) disconnect() }
            .show()
    }

    private fun stopScan() {
        scanning?.let { cb -> try { adapter()?.bluetoothLeScanner?.stopScan(cb) } catch (e: Exception) { } }
        scanning = null; autoScan = false
    }

    private fun pick(dev: BluetoothDevice) = a.main.post {
        if (device != null) return@post
        stopScan(); picker?.dismiss(); picker = null
        device = dev
        name = dev.name ?: "Strap"
        state("connecting") { put("name", name) }
        gatt = dev.connectGatt(a, false, callback, BluetoothDevice.TRANSPORT_LE)
    }

    fun disconnect() {
        userClosed = true
        stopScan(); picker?.dismiss(); picker = null
        val g = gatt
        if (g != null && connected) { g.disconnect(); return }
        // Not connected (still connecting, or between reconnection tries): nothing will call back, so end it here.
        g?.close(); gatt = null; device = null; wasOn = false; dropAt = 0L
        StrapService.stop(a); state("disconnected")
    }

    fun close() {
        stopScan()
        gatt?.close(); gatt = null; device = null; connected = false; wasOn = false; dropAt = 0L
        StrapService.stop(a)
    }

    private val callback: BluetoothGattCallback = object : BluetoothGattCallback() {
        override fun onConnectionStateChange(g: BluetoothGatt, status: Int, newState: Int) {
            if (newState == BluetoothProfile.STATE_CONNECTED) {
                // A short pause before discovery avoids the stalls some phones show right after connecting, and a
                // watchdog drops a connection whose discovery never answers, so the retry below can take over.
                a.main.postDelayed({ if (gatt === g) g.discoverServices() }, 250)
                a.main.postDelayed({ if (gatt === g && !connected) drop(g) }, 9000)
                return
            }
            if (newState != BluetoothProfile.STATE_DISCONNECTED) return
            val was = connected
            connected = false
            g.close()
            if (gatt === g) gatt = null
            val dev = device
            // A strap that drops mid-session (sweat, a loose strap, the phone in another room for a moment) is called
            // back at once, then after 0.5, 1, 2, 4 s and so on up to 10 s between tries, for up to three minutes. A
            // direct connection (not Android's slow background one) is used, so it is back within a second or two of
            // being in range. The page keeps the session going and marks the stretch with no beats as a gap.
            if (!userClosed && dev != null && wasOn) {
                val now = System.currentTimeMillis()
                if (dropAt == 0L) dropAt = now
                if (now - dropAt < RECONNECT_MS) {
                    val wait = if (retries == 0) 0L else minOf(10000L, 250L shl minOf(retries, 6))
                    retries++
                    state("reconnecting") { put("name", name); put("since", dropAt); put("try", retries) }
                    a.main.postDelayed({ if (!userClosed && gatt == null && device === dev) gatt = dev.connectGatt(a, false, this, BluetoothDevice.TRANSPORT_LE) }, wait)
                    return
                }
            } else if (!userClosed && dev != null && retries < 3) {
                // Never reached yet: three quick tries before saying so.
                retries++
                state("connecting") { put("name", name) }
                a.main.postDelayed({ if (!userClosed && gatt == null && device === dev) gatt = dev.connectGatt(a, false, this, BluetoothDevice.TRANSPORT_LE) }, 1500)
                return
            }
            wasOn = false; dropAt = 0L
            device = null
            StrapService.stop(a)
            state("disconnected") { put("msg", if (userClosed) "" else if (was || dropAt > 0) "The strap did not come back within three minutes." else "Could not reach the strap. Wet the electrodes and try again.") }
        }

        override fun onServicesDiscovered(g: BluetoothGatt, status: Int) {
            val ch = g.getService(hrService)?.getCharacteristic(hrMeasure) ?: return run { fail("This device has no heart-rate service."); g.disconnect() }
            // The shortest connection interval: each packet reaches the phone as soon as the strap sends it.
            try { g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH) } catch (e: Exception) { }
            g.setCharacteristicNotification(ch, true)
            val d = ch.getDescriptor(cccd) ?: return run { fail("This strap does not send its heart rate."); g.disconnect() }
            if (Build.VERSION.SDK_INT >= 33) g.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
            else { d.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE; g.writeDescriptor(d) }
        }

        override fun onDescriptorWrite(g: BluetoothGatt, d: BluetoothGattDescriptor, status: Int) {
            // A refused subscription would leave a strap that looks connected and never sends a beat: tried again instead.
            if (d.uuid != cccd) return
            if (status != BluetoothGatt.GATT_SUCCESS) { a.main.post { drop(g) }; return }
            heardAt = System.currentTimeMillis(); a.main.postDelayed({ watch(g) }, SILENT_MS / 3)
            connected = true; retries = 0; wasOn = true; dropAt = 0L
            // From here until it disconnects for good (retries included), the app stays alive with the screen off.
            StrapService.start(a, name)
            state("connected") { put("name", name); put("id", g.device.address) }
            // What else the strap tells over standard Bluetooth, one read at a time (GATT allows one in flight):
            // battery, where it is worn, its model and firmware. There is nothing more: no ECG or movement stream.
            reads.clear()
            reads.add(batteryService to batteryLevel); reads.add(hrService to sensorLocation)
            reads.add(infoService to modelNumber); reads.add(infoService to firmware)
            nextRead(g)
        }

        override fun onCharacteristicChanged(g: BluetoothGatt, ch: BluetoothGattCharacteristic, value: ByteArray) = beat(ch, value)
        @Deprecated("Android 12 and older")
        override fun onCharacteristicChanged(g: BluetoothGatt, ch: BluetoothGattCharacteristic) {
            if (Build.VERSION.SDK_INT < 33) beat(ch, ch.value ?: return)
        }
        override fun onCharacteristicRead(g: BluetoothGatt, ch: BluetoothGattCharacteristic, value: ByteArray, status: Int) { info(ch, value); nextRead(g) }
        @Deprecated("Android 12 and older")
        override fun onCharacteristicRead(g: BluetoothGatt, ch: BluetoothGattCharacteristic, status: Int) {
            if (Build.VERSION.SDK_INT < 33) { ch.value?.let { info(ch, it) }; nextRead(g) }
        }
    }

    // A strap sends about once a second, on skin or off. When Bluetooth still says connected but nothing has come for
    // SILENT_MS, the link is dead: it is dropped, and the usual calling back brings it up again.
    private fun watch(g: BluetoothGatt) {
        if (gatt !== g || !connected) return
        if (System.currentTimeMillis() - heardAt > SILENT_MS) drop(g) else a.main.postDelayed({ watch(g) }, SILENT_MS / 3)
    }
    // Some phones never answer a disconnect on a dead link; after three seconds it is taken as done.
    private fun drop(g: BluetoothGatt) {
        g.disconnect()
        a.main.postDelayed({ if (gatt === g) callback.onConnectionStateChange(g, BluetoothGatt.GATT_FAILURE, BluetoothProfile.STATE_DISCONNECTED) }, 3000)
    }

    private fun nextRead(g: BluetoothGatt) {
        while (reads.isNotEmpty()) {
            val (sv, c) = reads.removeFirst()
            val ch = g.getService(sv)?.getCharacteristic(c) ?: continue
            if (g.readCharacteristic(ch)) return
        }
    }

    private fun beat(ch: BluetoothGattCharacteristic, v: ByteArray) {
        // Stamped here, the moment Bluetooth delivers it, before any queue: beat times on the page stay true to the strap.
        if (ch.uuid != hrMeasure) return
        // The heart rate for the ongoing notification: uint16 when bit 0 of the flags is set, else uint8.
        heardAt = System.currentTimeMillis()
        if (v.size >= 2) {
            val flags = v[0].toInt()
            val bpm = if ((flags and 1) == 1 && v.size >= 3) (v[1].toInt() and 0xFF) or ((v[2].toInt() and 0xFF) shl 8) else v[1].toInt() and 0xFF
            StrapService.bpm(a, name, bpm)
            // Off skin (contact reported, and none): no figure, as on the page.
            LiveBeat.now = if (bpm in 25..240 && (flags and 6) != 4) LiveBeat(bpm, heardAt) else null
        }
        a.emit("hr", "{\"t\":${System.currentTimeMillis()},\"v\":" + v.joinToString(",", "[", "]") { (it.toInt() and 0xFF).toString() } + "}")
    }
    private fun info(ch: BluetoothGattCharacteristic, v: ByteArray) {
        if (v.isEmpty()) return
        when (ch.uuid) {
            batteryLevel -> state("battery") { put("battery", v[0].toInt() and 0xFF) }
            sensorLocation -> state("info") { put("loc", v[0].toInt() and 0xFF) }
            modelNumber -> state("info") { put("model", String(v, Charsets.UTF_8).trim().take(40)) }
            firmware -> state("info") { put("fw", String(v, Charsets.UTF_8).trim().take(40)) }
        }
    }

    companion object { private const val RECONNECT_MS = 180_000L; private const val SILENT_MS = 12_000L; private const val AUTO_MS = 600_000L }
}
