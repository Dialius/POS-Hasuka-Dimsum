import { useState, useEffect, useRef } from 'react'
import { AppProvider, useApp } from './context/AppContext'
import { gasApi } from './services/gasApi'
import { startSyncWorker, stopSyncWorker } from './services/syncWorker'
import { getSafeLogo } from './assets/logo'
import { AlertToastHost, subscribeToToasts, type ToastItem } from './components/Alert'
import LoginScreen from './components/LoginScreen'
import BukaShiftScreen from './components/BukaShiftScreen'
import CheckoutScreen from './components/CheckoutScreen'
import SuccessScreen from './components/SuccessScreen'
import ManageProductsScreen from './components/ManageProductsScreen'
import ReportScreen from './components/ReportScreen'
import TutupShiftScreen from './components/TutupShiftScreen'
import ShiftSummaryScreen, { type ShiftSummary as ShiftSummaryData } from './components/ShiftSummaryScreen'
import SettingsScreen from './components/SettingsScreen'
import { SettingsErrorBoundary } from './components/common/SettingsErrorBoundary'
import PettyCashScreen from './components/PettyCashScreen'
import ManagePromoScreen from './components/ManagePromoScreen'
import StokOpnameScreen from './components/StokOpnameScreen'
import OwnerDashboardScreen from './components/OwnerDashboardScreen'
import QrMenuScreen from './components/QrMenuScreen'
import KelolaResepScreen from './components/KelolaResepScreen'
import KelolaBahanBakuScreen from './components/KelolaBahanBakuScreen'
import StockInScreen from './components/StockInScreen'
import TransactionHistoryScreen from './components/TransactionHistoryScreen'
import { ReloadConfirmModal } from './components/common/ReloadConfirmModal'

type Screen =
  | 'login' | 'bukaShift' | 'checkout' | 'success' | 'history'
  | 'manageProducts' | 'managePromo' | 'stokOpname' | 'stockIn'
  | 'reports' | 'tutupShift' | 'shiftSummary' | 'settings' | 'pettyCash'
  | 'ownerDashboard' | 'qrMenu' | 'kelolaResep' | 'kelolaBahanBaku'

const FaviconUpdater = () => {
  const { receiptSettings } = useApp()
  useEffect(() => {
    const iconUrl = getSafeLogo(receiptSettings?.logoUrl);
    if (iconUrl) {
      try {
        let link = document.querySelector("link[rel~='icon']") as HTMLLinkElement | null;
        if (!link) {
          link = document.createElement('link');
          link.rel = 'icon';
          document.head.appendChild(link);
        }
        link.href = iconUrl;
      } catch (e) {}
    }
  }, [receiptSettings?.logoUrl])
  return null
}

// ── Global Live Connection Status (Auto-hide saat sudah sinkron agar tidak mengganggu) ────
function ConnectionIndicator() {
  const { isGlobalSyncing, isOnline, lastSyncTime } = useApp()
  const [showConnectedBadge, setShowConnectedBadge] = useState(true)
  const prevSyncingRef = useRef(isGlobalSyncing)

  useEffect(() => {
    // Jika sedang syncing atau offline, selalu tampilkan
    if (isGlobalSyncing || !isOnline) {
      setShowConnectedBadge(true)
    } else if (prevSyncingRef.current && !isGlobalSyncing && isOnline) {
      // Selesai syncing -> tampilkan hijau selama 3.5 detik lalu hilangkan
      setShowConnectedBadge(true)
      const timer = setTimeout(() => {
        setShowConnectedBadge(false)
      }, 3500)
      return () => clearTimeout(timer)
    }
    prevSyncingRef.current = isGlobalSyncing
  }, [isGlobalSyncing, isOnline])

  // Initial load: sembunyikan setelah 4 detik jika sudah terhubung
  useEffect(() => {
    const initialTimer = setTimeout(() => {
      if (isOnline && !isGlobalSyncing) {
        setShowConnectedBadge(false)
      }
    }, 4000)
    return () => clearTimeout(initialTimer)
  }, [])

  // Sembunyikan jika tidak ada status kritis dan sync sudah selesai
  if (!showConnectedBadge && isOnline && !isGlobalSyncing) {
    return null
  }

  const lastLabel = lastSyncTime
    ? `Sinkron terakhir ${new Date(lastSyncTime).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
    : 'Belum pernah sinkron'

  let color = '#B60000'
  let label = 'Tidak Terhubung ke Database (Mode Offline)'
  if (isOnline && isGlobalSyncing) {
    color = '#C9A227'
    label = 'Menyinkronkan Data...'
  } else if (isOnline) {
    color = '#5B8A2E'
    label = 'Database Cloud Terhubung'
  }

  return (
    <div
      className="fixed bottom-16 md:bottom-3 left-4 md:left-24 z-[150] flex items-center gap-2 px-3 py-1.5 rounded-full shadow-md pointer-events-none transition-all duration-300 animate-in fade-in"
      style={{ background: 'rgba(255,255,255,0.95)', border: '1px solid #E8D7C0' }}
      title={`${label} — ${lastLabel}`}
    >
      <span
        className={`inline-block w-2 h-2 rounded-full ${isGlobalSyncing ? 'animate-pulse' : ''}`}
        style={{ background: color }}
      />
      <span className="text-[10px] font-bold" style={{ color: '#6B5448' }}>{label}</span>
    </div>
  )
}

function App() {
  const [currentScreen, setCurrentScreen] = useState<Screen>('login')
  const [userRole, setUserRole] = useState<'owner' | 'kasir' | null>(null)
  const [lastTransaction, setLastTransaction] = useState<any>(null)
  const [lastShiftSummary, setLastShiftSummary] = useState<ShiftSummaryData | null>(null)

  const go = (s: Screen) => setCurrentScreen(s)

  const handleLogin = async (role: 'owner' | 'kasir', cashierName?: string) => {
    setUserRole(role)
    if (role === 'owner') {
      go('ownerDashboard')
    } else {
      try {
        const saved = localStorage.getItem('hasuka_active_shift')
        if (saved) {
          const shift = JSON.parse(saved)
          const isToday = new Date(shift.startTime).toDateString() === new Date().toDateString()
          // Hanya skip halaman buka shift jika kasir yang sama login di hari yang sama
          if (isToday && shift.cashierName === cashierName) {
            go('checkout')
            return
          }
          // Jika kasir berbeda, hapus shift yang nyangkut agar kasir baru bisa buka shift sendiri
          localStorage.removeItem('hasuka_active_shift')
        }
      } catch (e) {
        console.error('Error parsing active shift:', e)
      }

      // Multi-device Open Shift sync: jika di perangkat baru belum ada shift di localStorage,
      // periksa apakah sudah ada shift berstatus OPEN di server untuk kasir ini
      try {
        let branchId: string | undefined
        try {
          const cached = localStorage.getItem('hasuka_cached_outlets')
          if (cached) {
            const list = JSON.parse(cached)
            if (Array.isArray(list) && list.length > 0) branchId = list[0].id
          }
        } catch {}

        const serverData = await gasApi.getInitialData(branchId)
        if (serverData?.activeShift) {
          const s = serverData.activeShift
          const lastClosedId = localStorage.getItem('hasuka_last_closed_shift_id')
          if (s.id !== lastClosedId) {
            const isToday = new Date(s.startTime).toDateString() === new Date().toDateString()
            const isSameCashier = !cashierName || s.cashierName.toLowerCase() === cashierName.toLowerCase()
            if (isToday && isSameCashier) {
              localStorage.setItem('hasuka_active_shift', JSON.stringify(s))
              go('checkout')
              return
            }
          }
        }
      } catch (err) {
        console.warn('Gagal cek open shift di server saat login:', err)
      }

      go('bukaShift')
    }
  }

  // Strict role check: ONLY owner returns to ownerDashboard! Kasir strictly returns to checkout!
  const getBackTarget = (): Screen => (userRole === 'owner' ? 'ownerDashboard' : 'checkout')
  const getBackLabel = (): string => (userRole === 'owner' ? 'Owner' : 'Kasir')

  // Global Toasts: GAS sync errors + bus showToast() dari semua layar
  const [globalToasts, setGlobalToasts] = useState<ToastItem[]>([])

  const pushToast = (t: Omit<ToastItem, 'id'> & { id?: string }) => {
    setGlobalToasts(p => {
      // Anti-spam / Deduplikasi: Abaikan jika sudah ada toast aktif dengan id atau kombinasi title & description serupa
      const isDuplicate = p.some(
        x => (t.id && x.id === t.id) || (x.title === t.title && x.description === t.description)
      )
      if (isDuplicate) return p

      const id = t.id || Date.now().toString() + Math.random().toString(36).slice(2, 6)
      const dur = t.durationMs ?? 5000
      if (dur > 0) setTimeout(() => setGlobalToasts(prev => prev.filter(x => x.id !== id)), dur)

      // Batasi maksimal 2 notifikasi aktif bersamaan agar tidak menumpuk memenuhi layar
      const trimmed = p.length >= 2 ? p.slice(p.length - 1) : p
      return [...trimmed, { ...t, id }]
    })
  }

  useEffect(() => subscribeToToasts(pushToast), [])

  useEffect(() => {
    const handleGasSyncError = (e: Event) => {
      const ce = e as CustomEvent
      const msg = ce.detail?.message || ''
      pushToast({
        id: 'db-sync-error',
        variant: 'destructive',
        title: 'Tidak Terhubung ke Database',
        description: msg || 'Gagal memuat data dari Google Sheets. Aplikasi tetap dapat digunakan dalam mode offline.',
        durationMs: 6000
      })
    }

    const handleOffline = () => {
      pushToast({
        id: 'device-offline-toast',
        variant: 'destructive',
        title: 'Koneksi ke Database Terputus',
        description: 'Perangkat sedang dalam Mode Offline. Transaksi baru tetap tersimpan aman di perangkat dan akan disinkronkan otomatis saat online.',
        durationMs: 6000
      })
    }

    const handleOnline = () => {
      pushToast({
        id: 'device-online-toast',
        variant: 'success',
        title: 'Koneksi Pulih',
        description: 'Perangkat terhubung kembali ke internet. Menghubungkan ke database...',
        durationMs: 4000
      })
    }

    const handlePrinterPartialError = () => {
      pushToast({
        id: 'printer-partial-error',
        variant: 'destructive',
        title: 'Cetak Struk Terhenti',
        description: 'Struk mungkin tercetak sebagian. Periksa printer, lalu tekan Cetak Ulang.',
        durationMs: 8000
      })
    }

    const handlePrinterFallbackNotice = () => {
      pushToast({
        id: 'printer-fallback-notice',
        variant: 'info',
        title: 'Dialihkan ke Cetak Sistem',
        description: 'Cetak langsung ke printer gagal, dialihkan ke dialog cetak sistem.',
        durationMs: 5000
      })
    }

    window.addEventListener('gas-sync-error', handleGasSyncError)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)
    window.addEventListener('hasuka_printer_partial_error', handlePrinterPartialError)
    window.addEventListener('hasuka_printer_fallback_notice', handlePrinterFallbackNotice)
    return () => {
      window.removeEventListener('gas-sync-error', handleGasSyncError)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('hasuka_printer_partial_error', handlePrinterPartialError)
      window.removeEventListener('hasuka_printer_fallback_notice', handlePrinterFallbackNotice)
    }
  }, [])

  // Aktifkan Background SyncWorker untuk sinkronisasi antrean transaksi offline ke Google Sheets
  useEffect(() => {
    startSyncWorker(30000)
    return () => {
      stopSyncWorker()
    }
  }, [])

  // Notifikasi saat antrean outbox berhasil disinkronkan ke server
  useEffect(() => {
    const handleSyncCompleted = (e: Event) => {
      const ce = e as CustomEvent
      const count = ce.detail?.count || 0
      if (count > 0) {
        pushToast({
          variant: 'success',
          title: 'Sinkronisasi Berhasil',
          description: `${count} data antrean offline telah berhasil dikirim ke Google Sheets.`,
          durationMs: 4000
        })
      }
    }
    window.addEventListener('hasuka_sync_completed', handleSyncCompleted)
    return () => window.removeEventListener('hasuka_sync_completed', handleSyncCompleted)
  }, [])


  return (
    <AppProvider>
      <FaviconUpdater />
      <ReloadConfirmModal />
      <div className="flex flex-col w-full h-screen bg-background font-sans overflow-hidden">
        <AlertToastHost toasts={globalToasts} onDismiss={id => setGlobalToasts(p => p.filter(t => t.id !== id))} />
        <ConnectionIndicator />
        <div className="flex-1 overflow-hidden">
          {currentScreen === 'login' && (
            <LoginScreen onLogin={handleLogin} />
          )}
          {currentScreen === 'bukaShift' && (
            <BukaShiftScreen onBukaShift={() => go('checkout')} />
          )}
          {currentScreen === 'checkout' && (
            <CheckoutScreen onSuccess={(tx: any) => { setLastTransaction(tx); go('success') }} onNavigate={go} isOwner={userRole === 'owner'} />
          )}
          {currentScreen === 'success' && (
            <SuccessScreen transaction={lastTransaction} onNewTransaction={() => go('checkout')} />
          )}
          {currentScreen === 'history' && (
            <TransactionHistoryScreen onBack={() => go('checkout')} />
          )}
          {currentScreen === 'manageProducts' && (
            userRole === 'owner' ? (
              <ManageProductsScreen onBack={() => go(getBackTarget())} backLabel={getBackLabel()} onNavigate={s => go(s as Screen)} />
            ) : (
              <CheckoutScreen onSuccess={() => go('success')} onNavigate={go} isOwner={false} />
            )
          )}
          {currentScreen === 'managePromo' && (
            userRole === 'owner' ? (
              <ManagePromoScreen onBack={() => go(getBackTarget())} backLabel={getBackLabel()} onNavigate={s => go(s as Screen)} />
            ) : (
              <CheckoutScreen onSuccess={() => go('success')} onNavigate={go} isOwner={false} />
            )
          )}
          {currentScreen === 'stokOpname' && (
            <StokOpnameScreen onBack={() => go(getBackTarget())} backLabel={getBackLabel()} onNavigate={userRole === 'owner' ? (s => go(s as Screen)) : undefined} />
          )}
          {currentScreen === 'stockIn' && (
            <StockInScreen onBack={() => go(getBackTarget())} backLabel={getBackLabel()} onNavigate={userRole === 'owner' ? (s => go(s as Screen)) : undefined} />
          )}
          {currentScreen === 'reports' && (
            userRole === 'owner' ? (
              <ReportScreen onBack={() => go(getBackTarget())} backLabel={getBackLabel()} onNavigate={s => go(s as Screen)} />
            ) : (
              <CheckoutScreen onSuccess={() => go('success')} onNavigate={go} isOwner={false} />
            )
          )}
          {currentScreen === 'tutupShift' && (
            <TutupShiftScreen onShiftClose={(s) => { setLastShiftSummary(s); go('shiftSummary') }} onBack={() => go('checkout')} />
          )}
          {currentScreen === 'shiftSummary' && lastShiftSummary && (
            <ShiftSummaryScreen summary={lastShiftSummary} onDone={() => { setUserRole(null); go('login') }} />
          )}
          {currentScreen === 'settings' && (
            <SettingsErrorBoundary onBack={() => go(getBackTarget())}>
              <SettingsScreen
                userRole={userRole}
                onBack={() => go(getBackTarget())}
                backLabel={getBackLabel()}
                onNavigate={userRole === 'owner' ? (s => go(s as Screen)) : undefined}
              />
            </SettingsErrorBoundary>
          )}
          {currentScreen === 'pettyCash' && (
            <PettyCashScreen onBack={() => go(getBackTarget())} backLabel={getBackLabel()} />
          )}
          {currentScreen === 'ownerDashboard' && (
            userRole === 'owner' ? (
              <OwnerDashboardScreen onBack={() => { setUserRole(null); go('login') }} onNavigate={go} />
            ) : (
              <CheckoutScreen onSuccess={() => go('success')} onNavigate={go} isOwner={false} />
            )
          )}
          {currentScreen === 'qrMenu' && (
            <QrMenuScreen onBack={() => go(getBackTarget())} backLabel={getBackLabel()} />
          )}
          {currentScreen === 'kelolaResep' && (
            userRole === 'owner' ? (
              <KelolaResepScreen onBack={() => go('manageProducts')} onNavigate={(s => go(s as Screen))} />
            ) : (
              <CheckoutScreen onSuccess={() => go('success')} onNavigate={go} isOwner={false} />
            )
          )}
          {currentScreen === 'kelolaBahanBaku' && (
            userRole === 'owner' ? (
              <KelolaBahanBakuScreen onBack={() => go('ownerDashboard')} onNavigate={(s => go(s as Screen))} />
            ) : (
              <CheckoutScreen onSuccess={() => go('success')} onNavigate={go} isOwner={false} />
            )
          )}
        </div>
      </div>
    </AppProvider>
  )
}

export default App
