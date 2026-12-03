import React, { lazy, Suspense, useEffect, useRef, useState } from 'react'
import './App.css'

import AuthPage from './AuthPage'
import AccountPasswordSettings from './AccountPasswordSettings'
import logo from './assets/logo.png'
import { Home, CalendarDays, Wrench, Receipt, MoreHorizontal, ArrowRight, ArrowUpDown, Search, UserRound, User, Bell, Wallet, AlertTriangle, ChevronLeft, ChevronRight, ChevronDown, Plus, FileText, X, HardHat, Briefcase, Pencil, Clock, Trash2, Camera, ClipboardList, Truck, Package, Users, Share2, Copy, Download } from 'lucide-react'
import { getOffers, createOffer, updateOffer, deleteOffer, subscribeToOffers } from './lib/offersApi'
import {
  calculateEditedCostAmounts,
  getInvoiceCustomerPaidAmount,
} from './lib/financeCostCalculations'
import { buildDistributionTransferNote, findDistributionTransfer } from './lib/partnerSettlementHistory'
import { hasReadyDataAccess } from './lib/dataAccessReadiness'
import { getClients, subscribeToClients } from './lib/clientsApi'
import {
  createSupabaseJob,
  updateSupabaseJob,
  getJobs,
  uploadSupabaseFile,
  deleteSupabaseFile,
  appendSupabaseJobPhoto,
  renameSupabaseJobPhoto,
  removeSupabaseJobPhoto,
  appendSupabaseJobNote,
  updateSupabaseJobNote,
  deleteSupabaseJobNote,
  getDeletedJobs,
  softDeleteSupabaseJob,
  restoreSupabaseJob,
  hardDeleteSupabaseJob,
  resolveJobStorageUrls,
} from './lib/jobsApi'
import {
  getJobCosts,
  createJobCost,
  updateJobCost,
  deleteJobCost,
} from './lib/jobCostsApi'
import {
  getJobTimeEntries,
  getJobCalendarPlans,
  startJobTimer,
  createManualJobTimeEntry,
  updateManualJobTimeEntry,
  stopJobTimer,
  deleteJobTimeEntry,
} from './lib/jobTimeApi'
import {
  getJobProfitShares,
  saveJobProfitShares,
} from './lib/jobProfitShareApi'
import {
  getFinance,
  createFinance,
  updateFinance,
  deleteFinance,
  subscribeToFinance,
} from './lib/financeApi'
import {
  getJobPayments,
  getAllJobPayments,
} from './lib/jobPaymentsApi'
import {
  getPartnerSettlements,
  getProfitDistributions,
  createProfitDistribution,
  reverseProfitDistribution,
  getPartnerTransfers,
  createPartnerTransfer,
  subscribeToPartnerSettlements,
} from './lib/partnerSettlementApi'
import { supabase } from './lib/supabase'
import { getInvoices, subscribeToInvoices } from './lib/invoicesApi'
import {
  DEVICE_USERS,
  getOrCreateDeviceId,
  getLocalDeviceUser,
  saveLocalDeviceUser,
  isAnonymousSession,
  ensureLegacyAnonymousSession,
  claimDeviceInSupabase,
} from './lib/deviceAuth'

const ClientsPage = lazy(() => import('./ClientsPage.jsx'))
const OffersPage = lazy(() => import('./OffersPage.jsx'))
const InvoicesPage = lazy(() => import('./InvoicesPage.jsx'))
const JobDocuments = lazy(() => import('./JobDocuments.jsx'))


/* =====================================================
   LICZBY DZIESIĘTNE
   ===================================================== */

function parseDecimal(value) {
  if (value === null || value === undefined || String(value).trim() === '') return 0

  let normalized = String(value).trim().replace(/\s/g, '')

  if (normalized.includes(',') && normalized.includes('.')) {
    normalized = normalized.replace(/\./g, '').replace(',', '.')
  } else {
    normalized = normalized.replace(',', '.')
  }

  const number = Number(normalized)
  return Number.isFinite(number) ? number : 0
}

function quantityInputValue(value) {
  return value == null || value === 0 || value === '0' ? '' : value
}

function workedHoursToDecimal(hours, minutes) {
  const hoursText = String(hours ?? '').trim()
  const minutesText = String(minutes ?? '').trim()

  if (hoursText === '' && minutesText === '') return null

  const h = hoursText === '' ? 0 : Number(hoursText)
  const m = minutesText === '' ? 0 : Number(minutesText)

  if (!Number.isFinite(h) || !Number.isFinite(m)) return null
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null
  if (h < 0 || h > 24 || m < 0 || m > 59) return null
  if (h === 24 && m !== 0) return null

  return h + m / 60
}

function splitWorkedHours(value) {
  if (value === null || value === undefined || value === '') {
    return { hours: '', minutes: '' }
  }

  const totalMinutes = Math.round(Number(value) * 60)
  if (!Number.isFinite(totalMinutes)) {
    return { hours: '', minutes: '' }
  }

  return {
    hours: String(Math.floor(totalMinutes / 60)),
    minutes: String(totalMinutes % 60),
  }
}

function formatWorkedHours(value) {
  const parts = splitWorkedHours(value)
  if (parts.hours === '' && parts.minutes === '') return ''
  const hours = Number(parts.hours) || 0
  const minutes = Number(parts.minutes) || 0

  if (minutes === 0) return `${hours} h`
  if (hours === 0) return `${minutes} min`
  return `${hours} h ${minutes} min`
}


function formatDisplayNumber(value, options = {}) {
  const number = Number(value || 0)
  return new Intl.NumberFormat('pl-PL', {
    maximumFractionDigits: options.maximumFractionDigits ?? 2,
    minimumFractionDigits: options.minimumFractionDigits ?? 0,
    useGrouping: true,
  }).format(Number.isFinite(number) ? number : 0).replace(/ /g, '\u00A0')
}

function formatDisplayMoney(value) {
  return formatDisplayNumber(value, { maximumFractionDigits: 2 }) + ' zł'
}

function capitalizeWordsForSave(value) {
  const text = String(value ?? '').trim()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''
}

function getInvoiceRemaining(invoice) {
  const gross = Math.max(0, Number(invoice?.grossAmount || 0))
  const paid = Math.max(0, Number(invoice?.paidAmount || 0))
  const vatSettled = Math.max(0, Number(invoice?.vatSettledAmount || 0))

  return Math.max(0, gross - vatSettled - paid)
}

function capitalizeDisplay(value) {
  const text = String(value ?? '').trim()
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : ''
}

/* =====================================================
   DANE STARTOWE
   ===================================================== */

const invoiceBelongsToJob = (invoice, jobId) =>
  String(invoice?.jobId || '') === String(jobId) ||
  (Array.isArray(invoice?.items) && invoice.items.some(item => String(item?.sourceJobId || '') === String(jobId)))

const defaultJobs = [
  {
    id: 1,
    name: 'K6',
    location: 'Statek X',
    progress: 65,
    completed: false,
    completedAt: null,

    quantities: {
      mb: 300,
      m2: 20,
      kg: 0,
    },

    rates: {
      mb: 100,
      m2: 220,
      kg: 0,
    },

    documents: {
      material: null,
      assembly: null,
    },

    notes: [],
    photos: [],
    mainPhoto: null,
  },

  {
    id: 2,
    name: 'K8',
    location: 'Statek Y',
    progress: 40,
    completed: false,
    completedAt: null,

    quantities: {
      mb: 180,
      m2: 12,
      kg: 0,
    },

    rates: {
      mb: 100,
      m2: 220,
      kg: 0,
    },

    documents: {
      material: null,
      assembly: null,
    },

    notes: [],
    photos: [],
    mainPhoto: null,
  },

  {
    id: 3,
    name: 'K10',
    location: 'Hala montażowa',
    progress: 15,
    completed: false,
    completedAt: null,

    quantities: {
      mb: 120,
      m2: 0,
      kg: 0,
    },

    rates: {
      mb: 100,
      m2: 220,
      kg: 0,
    },

    documents: {
      material: null,
      assembly: null,
    },

    notes: [],
    photos: [],
    mainPhoto: null,
  },

  {
    id: 4,
    name: 'K12',
    location: 'Statek Z',
    progress: 100,
    completed: true,
    completedAt: '2026-09-05',

    quantities: {
      mb: 250,
      m2: 30,
      kg: 0,
    },

    rates: {
      mb: 100,
      m2: 220,
      kg: 0,
    },

    documents: {
      material: null,
      assembly: null,
    },

    notes: [],
    photos: [],
    mainPhoto: null,
  },
]


/* =====================================================
   WŁASNE KOMUNIKATY / POTWIERDZENIA
   Zastępują brzydkie komunikaty przeglądarki.
   ===================================================== */

let appDialogResolver = null

function normalizeDialogMessage(message) {
  return String(message ?? '').replace(/\\n/g, '\n')
}

function openAppDialog(config) {
  if (appDialogResolver) {
    appDialogResolver(config.type === 'confirm' ? false : null)
    appDialogResolver = null
  }

  return new Promise((resolve) => {
    appDialogResolver = resolve

    window.dispatchEvent(
      new CustomEvent('aeroinstal-app-dialog', {
        detail: config,
      })
    )
  })
}

function showCustomAlert(message) {
  return openAppDialog({
    type: 'alert',
    title: 'Komunikat',
    message: normalizeDialogMessage(message),
  })
}

function showCustomConfirm(message) {
  return openAppDialog({
    type: 'confirm',
    title: 'Potwierdzenie',
    message: normalizeDialogMessage(message),
  })
}

function showCustomPrompt(message, defaultValue = '') {
  return openAppDialog({
    type: 'prompt',
    title: 'Edytuj nazwę',
    message: normalizeDialogMessage(message),
    defaultValue: defaultValue ?? '',
  })
}

function AppDialogHost() {
  const [dialog, setDialog] = useState(null)
  const [promptValue, setPromptValue] = useState('')

  useEffect(() => {
    const handleDialog = (event) => {
      const nextDialog = event.detail
      if (!nextDialog) return

      setPromptValue(nextDialog.defaultValue || '')
      setDialog(nextDialog)
    }

    window.addEventListener(
      'aeroinstal-app-dialog',
      handleDialog
    )

    return () => {
      window.removeEventListener(
        'aeroinstal-app-dialog',
        handleDialog
      )
    }
  }, [])

  if (!dialog) {
    return null
  }

  const finish = (value) => {
    const resolver = appDialogResolver
    appDialogResolver = null
    setDialog(null)

    if (resolver) {
      resolver(value)
    }
  }

  const isConfirm = dialog.type === 'confirm'
  const isPrompt = dialog.type === 'prompt'

  return (
    <div
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && isConfirm) {
          finish(false)
        }
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 99999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        background: 'rgba(8, 23, 48, 0.48)',
        backdropFilter: 'blur(3px)',
        WebkitBackdropFilter: 'blur(3px)',
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-dialog-title"
        style={{
          width: '100%',
          maxWidth: '430px',
          background: '#ffffff',
          borderRadius: '26px',
          boxShadow: '0 24px 70px rgba(0, 25, 60, 0.28)',
          overflow: 'hidden',
          border: '1px solid rgba(15, 48, 90, 0.08)',
        }}
      >
        <div style={{ padding: '26px 24px 20px' }}>
          <div
            style={{
              width: '52px',
              height: '52px',
              borderRadius: '16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: isConfirm
                ? '#fff4df'
                : isPrompt
                  ? '#eaf5ff'
                  : '#eaf7f0',
              fontSize: '25px',
              marginBottom: '16px',
            }}
          >
            {isConfirm ? '⚠️' : isPrompt ? '✏️' : '✓'}
          </div>

          <div
            id="app-dialog-title"
            style={{
              color: '#12234f',
              fontSize: '23px',
              fontWeight: 800,
              lineHeight: 1.2,
              marginBottom: '10px',
            }}
          >
            {dialog.title}
          </div>

          <div
            style={{
              color: '#64748b',
              fontSize: '16px',
              lineHeight: 1.5,
              whiteSpace: 'pre-line',
            }}
          >
            {dialog.message}
          </div>

          {isPrompt && (
            <input
              autoFocus
              value={promptValue}
              onChange={(event) => setPromptValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  finish(promptValue.trim())
                }
                if (event.key === 'Escape') {
                  finish(null)
                }
              }}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                marginTop: '18px',
                padding: '14px 16px',
                borderRadius: '14px',
                border: '1px solid #d7e1eb',
                outline: 'none',
                fontSize: '16px',
                color: '#12234f',
                background: '#f8fbfe',
              }}
            />
          )}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isConfirm || isPrompt ? '1fr 1fr' : '1fr',
            gap: '10px',
            padding: '0 24px 24px',
          }}
        >
          {isConfirm && (
            <button
              type="button"
              onClick={() => finish(false)}
              style={{
                minHeight: '50px',
                borderRadius: '15px',
                border: '1px solid #d7e1eb',
                background: '#f5f8fb',
                color: '#526174',
                fontSize: '16px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Anuluj
            </button>
          )}

          {isPrompt && (
            <button
              type="button"
              onClick={() => finish(null)}
              style={{
                minHeight: '50px',
                borderRadius: '15px',
                border: '1px solid #d7e1eb',
                background: '#f5f8fb',
                color: '#526174',
                fontSize: '16px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Anuluj
            </button>
          )}

          <button
            type="button"
            autoFocus={!isPrompt}
            onClick={() =>
              finish(
                isConfirm
                  ? true
                  : isPrompt
                    ? promptValue.trim()
                    : true
              )
            }
            style={{
              minHeight: '50px',
              borderRadius: '15px',
              border: 'none',
              background: isConfirm ? '#dc3545' : '#168fe5',
              color: '#ffffff',
              fontSize: '16px',
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {isConfirm ? 'Usuń' : isPrompt ? 'Zapisz' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  )
}


/* =====================================================
   APP
   ===================================================== */

class JobsErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, info) {
    console.error('Błąd zakładki Realizacje:', error, info)
  }

  render() {
    if (this.state.error) {
      const message = this.state.error?.message || String(this.state.error)
      return (
        <div className="sub-page" style={{ padding: '24px 16px 140px' }}>
          <div className="detail-card" style={{ border: '1px solid #f0caca', background: '#fff8f8' }}>
            <div className="small-label" style={{ color: '#c43d3d' }}>BŁĄD ZAKŁADKI REALIZACJE</div>
            <h2 style={{ marginTop: '8px', color: '#12234f' }}>Aplikacja napotkała błąd</h2>
            <p style={{ color: '#657491', lineHeight: 1.5 }}>Zamiast białego ekranu pokazuję teraz dokładny komunikat.</p>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', background: '#ffffff', border: '1px solid #eadede', borderRadius: '12px', padding: '12px', color: '#8b2525', fontSize: '12px' }}>{message}</pre>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function App() {

  const [deviceId] = useState(() => getOrCreateDeviceId())
  const [deviceUser, setDeviceUser] = useState(() => getLocalDeviceUser())
  const [deviceLoading, setDeviceLoading] = useState(true)
  const [deviceAuthError, setDeviceAuthError] = useState(null)
  const [authSession, setAuthSession] = useState(null)
  const [organizationMembers, setOrganizationMembers] = useState([])
  const [authChecked, setAuthChecked] = useState(false)
  const [authOrganizationId, setAuthOrganizationId] = useState(null)
  const [authOrganizationChecked, setAuthOrganizationChecked] = useState(false)
  const [authRecovery, setAuthRecovery] = useState(false)

  // Dane aplikacji mogą być pobierane dopiero po zakończeniu weryfikacji
  // sesji oraz starego przypisania urządzenia. Wcześniej deviceUser może być
  // odczytany z localStorage, ale sesja Supabase nie jest jeszcze gotowa,
  // więc RLS zwróci pustą listę. To powodowało wyzerowanie Start/Realizacje.
  const dataAccessReady = hasReadyDataAccess({
    authChecked,
    authOrganizationChecked,
    authOrganizationId,
    authSession,
    deviceLoading,
    deviceUser,
  })

  useEffect(() => {
    let mounted = true

    const applySession = async (session, recovery = false) => {
      const permanentSession = session && !isAnonymousSession(session) ? session : null

      setAuthSession(permanentSession)
      setAuthRecovery(recovery)
      setAuthChecked(true)

      if (!permanentSession) {
        setAuthOrganizationId(null)
        setAuthOrganizationChecked(true)
        return
      }

      const { data: membership, error } = await supabase
        .from('organization_members')
        .select('organization_id')
        .limit(1)
        .maybeSingle()

      if (!mounted) return

      if (error) {
        console.error('Nie udało się pobrać firmy użytkownika:', error)
      }

      setAuthOrganizationId(membership?.organization_id || null)
      setAuthOrganizationChecked(true)
    }

    supabase.auth.getSession()
      .then(({ data }) => {
        if (!mounted) return
        return applySession(data.session || null, false)
      })
      .catch((error) => {
        console.error('Nie udało się sprawdzić sesji logowania:', error)
        if (mounted) {
          setAuthSession(null)
          setAuthChecked(true)
          setAuthOrganizationId(null)
          setAuthOrganizationChecked(true)
        }
      })

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return
      void applySession(session || null, _event === 'PASSWORD_RECOVERY')
    })

    return () => {
      mounted = false
      authListener?.subscription?.unsubscribe()
    }
  }, [])

  const [activePage, setActivePage] =
    useState('start')

  const [clients, setClients] = useState([])

  const [offers, setOffers] = useState([])

  const [invoices, setInvoices] = useState([])
  const [invoiceJobToCreate, setInvoiceJobToCreate] = useState(null)
  const [invoiceToOpen, setInvoiceToOpen] = useState(null)

  // Płatności są potrzebne również na Dashboardzie. FinancePage ma własny stan,
  // ale Dashboard renderuje się bezpośrednio w App, więc pobieramy je tutaj.
  const [dashboardJobPayments, setDashboardJobPayments] = useState([])

  useEffect(() => {
    let cancelled = false

    const loadDashboardPayments = async () => {
      if (!dataAccessReady) return
      try {
        const remotePayments = await getAllJobPayments()
        if (!cancelled) {
          setDashboardJobPayments(Array.isArray(remotePayments) ? remotePayments : [])
        }
      } catch (error) {
        console.error('Nie udało się wczytać płatności dla Dashboardu:', error)
      }
    }

    loadDashboardPayments()

    return () => {
      cancelled = true
    }
  }, [dataAccessReady])

  useEffect(() => {
    let cancelled = false
    const loadOffers = async () => {
      try {
        const remoteOffers = await getOffers()
        if (!cancelled) setOffers(Array.isArray(remoteOffers) ? remoteOffers : [])
      } catch (error) {
        console.error('Nie udało się wczytać ofert:', error)
      }
    }
    if (!dataAccessReady) return () => { cancelled = true }
    loadOffers()
    const unsubscribe = subscribeToOffers((payload) => {
      if (payload.eventType === 'DELETE' && payload.old?.id) {
        setOffers((current) => current.filter((offer) => String(offer.id) !== String(payload.old.id)))
        return
      }
      if (!payload.new?.id) return
      getOffers().then((fresh) => setOffers(fresh)).catch((error) => console.error('Nie udało się odświeżyć ofert:', error))
    })
    return () => { cancelled = true; unsubscribe() }
  }, [dataAccessReady])

  useEffect(() => {
    let cancelled = false
    const loadInvoices = async () => {
      try {
        const remote = await getInvoices()
        if (!cancelled) setInvoices(Array.isArray(remote) ? remote : [])
      } catch (error) {
        console.error('Nie udało się wczytać faktur:', error)
      }
    }
    if (!dataAccessReady) return () => { cancelled = true }
    loadInvoices()
    const unsubscribe = subscribeToInvoices((payload) => {
      if (payload.eventType === 'DELETE' && payload.old?.id) {
        setInvoices((current) => current.filter((item) => String(item.id) !== String(payload.old.id)))
        return
      }
      loadInvoices()
    })
    const handleLocalChange = () => loadInvoices()
    window.addEventListener('aeroinstal-invoices-changed', handleLocalChange)
    return () => {
      cancelled = true
      unsubscribe()
      window.removeEventListener('aeroinstal-invoices-changed', handleLocalChange)
    }
  }, [dataAccessReady])

  const loadClients = async () => {
    try {
      const remoteClients = await getClients()
      setClients(Array.isArray(remoteClients) ? remoteClients : [])
    } catch (error) {
      console.error('Nie udało się wczytać klientów:', error)
    }
  }


  const [selectedJob, setSelectedJob] =
    useState(null)


  const [addingJob, setAddingJob] =
    useState(false)





  useEffect(() => {
    let cancelled = false

    const loadDeviceUser = async () => {
      const localUser = getLocalDeviceUser()

      try {
        if (!localUser || !DEVICE_USERS.includes(localUser)) {
          setDeviceUser(null)
          return
        }

        await ensureLegacyAnonymousSession()

        const assignedUser = await claimDeviceInSupabase(deviceId, localUser)

        if (cancelled) return

        saveLocalDeviceUser(assignedUser)
        setDeviceAuthError(null)
        setDeviceUser(assignedUser)

        // Stare urządzenie korzysta z sesji anonimowej + device_users,
        // więc applySession nie ustawia authOrganizationId. Terminarz
        // potrzebuje jednak identyfikatora firmy do zapisu planów.
        // Pobieramy go po udanym przypisaniu urządzenia, gdy RLS zna już
        // właściwą organizację.
        try {
          const { data: deviceMembership, error: membershipError } = await supabase
            .from('organization_members')
            .select('organization_id')
            .limit(1)
            .maybeSingle()

          if (membershipError) {
            console.error('Nie udało się pobrać firmy urządzenia:', membershipError)
          } else if (deviceMembership?.organization_id) {
            setAuthOrganizationId(deviceMembership.organization_id)
            setAuthOrganizationChecked(true)
          }
        } catch (membershipError) {
          console.error('Nie udało się ustawić firmy urządzenia:', membershipError)
        }

        // Po udanym przypisaniu urządzenia wymuś pierwszy odczyt Realizacji
        // z aktywną sesją Supabase. Nie czekamy tutaj na kolejność renderów
        // ani na zmianę flagi dataAccessReady — to eliminuje sytuację,
        // w której ekran Start/Realizacje zostaje pusty po pierwszym wejściu.
        try {
          const initialJobs = await getJobs()
          if (!cancelled && Array.isArray(initialJobs)) {
            setJobs(initialJobs)
          }
        } catch (jobsError) {
          console.error('Nie udało się od razu wczytać realizacji po autoryzacji:', jobsError)
        }

        // Nie przeładowujemy aplikacji po przypisaniu urządzenia.
        // Kolejny render uruchomi ładowanie danych dopiero po zakończeniu
        // deviceLoading, dzięki czemu RLS ma już właściwą sesję anonimową.
      } catch (error) {
        console.error('Nie udało się uwierzytelnić urządzenia Aeroinstal:', error)
        if (!cancelled) setDeviceAuthError(error?.message || 'Nie udało się zweryfikować tego urządzenia.')

        // Nie wylogowujemy sesji anonimowej po błędzie claim_legacy_device.
        // Wylogowanie niszczy jedyny identyfikator sesji urządzenia; ponowienie
        // tworzy wtedy nowe konto i pogłębia konflikt z przypisaniem w bazie.
        if (!cancelled) {
          setDeviceUser(null)
        }
      } finally {
        if (!cancelled) setDeviceLoading(false)
      }
    }

    loadDeviceUser()
    return () => { cancelled = true }
  }, [deviceId])

  const retryLegacyDeviceAuthentication = async () => {
    setDeviceAuthError(null)
    setDeviceLoading(true)
    try {
      const localUser = getLocalDeviceUser()
      if (!localUser) throw new Error('Brak zapisanego użytkownika starego urządzenia.')
      const assignedUser = await claimDeviceInSupabase(deviceId, localUser)
      saveLocalDeviceUser(assignedUser)
      setDeviceUser(assignedUser)
    } catch (error) {
      setDeviceAuthError(error?.message || 'Nie udało się zweryfikować tego urządzenia.')
    } finally {
      setDeviceLoading(false)
    }
  }

  const handleDeviceUserSelect = async (user) => {
    if (!DEVICE_USERS.includes(user) || !deviceId || deviceLoading) return

    try {
      setDeviceLoading(true)
      const assignedUser = await claimDeviceInSupabase(deviceId, user)

      if (!DEVICE_USERS.includes(assignedUser)) {
        throw new Error('Nieprawidłowe przypisanie użytkownika urządzenia.')
      }

      saveLocalDeviceUser(assignedUser)
      setDeviceUser(assignedUser)
    } catch (error) {
      console.error('Nie udało się przypisać urządzenia:', error)
      await showCustomAlert(
        error?.message
          ? `Nie udało się przypisać telefonu.\\n\\n${error.message}`
          : 'Nie udało się przypisać telefonu.'
      )
    } finally {
      setDeviceLoading(false)
    }
  }

  const [settings, setSettings] =
    useState(() => {

      try {
        const savedSettings =
          localStorage.getItem('moja_firma_settings') ||
          localStorage.getItem('aeroinstal_settings')
        if (savedSettings) {
          const parsed = JSON.parse(savedSettings)
          return {
            users: {
              first: 'Łukasz',
              second: 'Paweł',
              active: deviceUser || '',
            },
            rates: parsed.rates || {
              mb: '100',
              m2: '220',
              kg: '',
            },
            company: {
              shortName: parsed.company?.shortName || '',
              name: parsed.company?.name || '',
              nip: parsed.company?.nip || '',
              regon: parsed.company?.regon || '',
              address: parsed.company?.address || '',
              email: parsed.company?.email || '',
              bankAccount: parsed.company?.bankAccount || '',
            },
            categories: parsed.categories || [
              { name: 'ZUS', enabled: true },
              { name: 'Podatek', enabled: true },
              { name: 'Inne', enabled: true },
            ],
          }
        }
      } catch (error) {
        console.error('Nie udało się wczytać ustawień:', error)
      }

      return {
        users: {
          first: 'Łukasz',
          second: 'Paweł',
          active: deviceUser || '',
        },
        rates: {
          mb: '100',
          m2: '220',
          kg: '',
        },
        company: {
          shortName: '',
          name: '',
          nip: '',
          regon: '',
          address: '',
          email: '',
          bankAccount: '',
        },
        categories: [
          { name: 'ZUS', enabled: true },
          { name: 'Podatek', enabled: true },
          { name: 'Inne', enabled: true },
        ],
      }
    })


  useEffect(() => {

    try {
      localStorage.setItem(
        'moja_firma_settings',
        JSON.stringify(settings)
      )
    } catch (error) {
      console.error('Nie udało się zapisać ustawień:', error)
    }

  }, [settings])


  useEffect(() => {
    let cancelled = false

    if (!dataAccessReady) return () => { cancelled = true }

    const load = async () => {
      try {
        const remoteClients = await getClients()
        if (!cancelled) setClients(Array.isArray(remoteClients) ? remoteClients : [])
      } catch (error) {
        console.error('Nie udało się wczytać klientów:', error)
      }
    }

    load()

    const unsubscribe = subscribeToClients((payload) => {
      if (payload.eventType === 'DELETE' && payload.old?.id) {
        setClients((current) => current.filter((client) => client.id !== payload.old.id))
        return
      }

      if (!payload.new?.id) return
      const incoming = {
        id: payload.new.id,
        name: payload.new.name || '',
        shortName: payload.new.short_name || payload.new.name || '',
        nip: payload.new.nip || '',
        address: payload.new.address || '',
        contactName: payload.new.contact_name || '',
        phone: payload.new.phone || '',
        email: payload.new.email || '',
        notes: payload.new.notes || '',
        organizationId: payload.new.organization_id || null,
        createdAt: payload.new.created_at || null,
        updatedAt: payload.new.updated_at || null,
      }

      setClients((current) => {
        const exists = current.some((client) => client.id === incoming.id)
        if (exists) return current.map((client) => client.id === incoming.id ? incoming : client)
        return [...current, incoming].sort((a, b) => a.name.localeCompare(b.name, 'pl'))
      })
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [dataAccessReady])


  /*
   * Wczytanie robót.
   */

  /*
   * Realizacje są przechowywane wspólnie w Supabase.
   *
   * LocalStorage nie jest źródłem danych robót, ponieważ każdy
   * telefon/komputer ma własną pamięć lokalną. Korzystanie z niej
   * jako dodatkowego źródła powodowało różne listy robót na
   * urządzeniach oraz duplikaty.
   */
  const [jobs, setJobs] =
    useState([])

  const [deletedJobs, setDeletedJobs] =
    useState([])

  const [generalReminders, setGeneralReminders] =
    useState([])

  const [generalRemindersLoading, setGeneralRemindersLoading] =
    useState(true)


  /*
   * Wczytanie robót z Supabase po uruchomieniu aplikacji.
   *
   * Supabase jest jedynym źródłem prawdy dla listy robót.
   * Nie dokładamy żadnych starych lokalnych rekordów.
   */
  useEffect(() => {

    let cancelled = false
    if (!dataAccessReady) return () => { cancelled = true }

    const loadJobsFromSupabase = async () => {

      try {

        const remoteJobs = await getJobs()

        if (
          cancelled ||
          !Array.isArray(remoteJobs)
        ) {
          return
        }

        setJobs(remoteJobs)

        try {
          const remoteDeletedJobs = await getDeletedJobs()
          if (!cancelled) {
            setDeletedJobs(remoteDeletedJobs)
          }
        } catch (trashError) {
          console.error(
            'Nie udało się wczytać kosza z Supabase:',
            trashError
          )
        }

        console.log(
          'Realizacje wczytane z Supabase:',
          remoteJobs.length
        )

      } catch (error) {

        console.error(
          'Nie udało się wczytać robót z Supabase:',
          error
        )

      }

    }

    if (!dataAccessReady) return () => { cancelled = true }
    loadJobsFromSupabase()

    return () => {
      cancelled = true
    }

  }, [dataAccessReady])


  /*
   * Wczytanie ogólnych przypomnień z Supabase.
   */
  useEffect(() => {

    let cancelled = false

    const loadGeneralReminders = async () => {
      try {
        const { data, error } = await supabase
          .from('general_reminders')
          .select('*')
          .order('done', { ascending: true })
          .order('date', { ascending: true, nullsFirst: false })
          .order('created_at', { ascending: false })

        if (error) throw error

        if (!cancelled) {
          setGeneralReminders(Array.isArray(data) ? data : [])
        }
      } catch (error) {
        console.error('Nie udało się wczytać ogólnych przypomnień:', error)
      } finally {
        if (!cancelled) setGeneralRemindersLoading(false)
      }
    }

    if (!dataAccessReady) return () => { cancelled = true }
    loadGeneralReminders()

    const channel = supabase
      .channel('aeroinstal-general-reminders-realtime')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'general_reminders',
        },
        (payload) => {
          if (payload.eventType === 'DELETE') {
            const deletedId = payload.old?.id
            if (!deletedId) return
            setGeneralReminders((current) =>
              current.filter((item) => String(item.id) !== String(deletedId))
            )
            return
          }

          if (!payload.new?.id) return

          setGeneralReminders((current) => {
            const exists = current.some(
              (item) => String(item.id) === String(payload.new.id)
            )

            if (!exists) return [payload.new, ...current]

            return current.map((item) =>
              String(item.id) === String(payload.new.id)
                ? payload.new
                : item
            )
          })
        }
      )
      .subscribe()

    return () => {
      cancelled = true
      supabase.removeChannel(channel)
    }
  }, [dataAccessReady])


  const addGeneralReminder = async ({ text, date }) => {
    const cleanText = String(text || '').trim()
    if (!cleanText) return

    const optimisticId =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`

    const optimisticReminder = {
      id: optimisticId,
      text: cleanText,
      date: date || null,
      time: null,
      done: false,
      created_at: new Date().toISOString(),
    }

    setGeneralReminders((current) => [optimisticReminder, ...current])

    try {
      const { data, error } = await supabase
        .from('general_reminders')
        .insert({
          text: cleanText,
          date: date || null,
          done: false,
        })
        .select()
        .single()

      if (error) throw error

      setGeneralReminders((current) => [
        data,
        ...current.filter((item) => String(item.id) !== String(optimisticId)),
      ])
    } catch (error) {
      console.error('Nie udało się dodać przypomnienia:', error)
      setGeneralReminders((current) =>
        current.filter((item) => String(item.id) !== String(optimisticId))
      )
      showCustomAlert('Nie udało się dodać przypomnienia. Spróbuj ponownie.')
    }
  }


  const toggleGeneralReminder = async (reminder) => {
    const nextDone = !Boolean(reminder.done)

    setGeneralReminders((current) =>
      current.map((item) =>
        String(item.id) === String(reminder.id)
          ? { ...item, done: nextDone }
          : item
      )
    )

    try {
      const { data, error } = await supabase
        .from('general_reminders')
        .update({ done: nextDone })
        .eq('id', reminder.id)
        .select()
        .single()

      if (error) throw error

      setGeneralReminders((current) =>
        current.map((item) =>
          String(item.id) === String(reminder.id) ? data : item
        )
      )
    } catch (error) {
      console.error('Nie udało się zmienić przypomnienia:', error)
      setGeneralReminders((current) =>
        current.map((item) =>
          String(item.id) === String(reminder.id)
            ? { ...item, done: Boolean(reminder.done) }
            : item
        )
      )
      showCustomAlert('Nie udało się zmienić przypomnienia. Spróbuj ponownie.')
    }
  }


  const deleteGeneralReminder = async (reminder) => {
    const confirmed = await showCustomConfirm(
      `Usunąć przypomnienie „${reminder.text || ''}”?`
    )

    if (!confirmed) return

    const previous = generalReminders

    setGeneralReminders((current) =>
      current.filter((item) => String(item.id) !== String(reminder.id))
    )

    try {
      const { error } = await supabase
        .from('general_reminders')
        .delete()
        .eq('id', reminder.id)

      if (error) throw error
    } catch (error) {
      console.error('Nie udało się usunąć przypomnienia:', error)
      setGeneralReminders(previous)
      showCustomAlert('Nie udało się usunąć przypomnienia. Spróbuj ponownie.')
    }
  }


  const toggleJobTask = async (job, noteId) => {
    const note = (job?.notes || []).find(
      (item) => String(item.id) === String(noteId)
    )

    if (!note) return

    const updatedJob = {
      ...job,
      notes: (job.notes || []).map((item) =>
        String(item.id) === String(noteId)
          ? { ...item, done: !Boolean(item.done) }
          : item
      ),
    }

    setJobs((currentJobs) =>
      currentJobs.map((item) =>
        String(item.id) === String(job.id) ? updatedJob : item
      )
    )

    setSelectedJob((current) =>
      current && String(current.id) === String(job.id)
        ? updatedJob
        : current
    )

    try {
      await updateSupabaseJob(updatedJob)
    } catch (error) {
      console.error('Nie udało się zmienić zadania realizacje:', error)
      setJobs((currentJobs) =>
        currentJobs.map((item) =>
          String(item.id) === String(job.id) ? job : item
        )
      )
      setSelectedJob((current) =>
        current && String(current.id) === String(job.id) ? job : current
      )
      showCustomAlert('Nie udało się zmienić zadania. Spróbuj ponownie.')
    }
  }


  /*
   * Automatyczne czyszczenie kosza po 30 dniach.
   * Pliki ze Storage są usuwane razem z realizacją.
   */
  useEffect(() => {

    let cancelled = false

    const cleanupOldTrash = async () => {
      try {
        const trash = await getDeletedJobs()
        const [trashInvoices, trashPayments] = await Promise.all([
          getInvoices(),
          getAllJobPayments(),
        ])
        const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000

        for (const job of trash) {
          if (cancelled || !job.deletedAt) {
            continue
          }

          const deletedTime = new Date(job.deletedAt).getTime()

          if (!Number.isFinite(deletedTime) || deletedTime > cutoff) {
            continue
          }

          const linkedInvoices = trashInvoices.filter(
            (invoice) => invoiceBelongsToJob(invoice, job.id)
          )
          const linkedPayments = trashPayments.filter(
            (payment) => String(payment.jobId || '') === String(job.id)
          )

          // Nie usuwamy automatycznie realizacji, która ma historię finansową.
          // Dzięki temu 30-dniowe czyszczenie kosza nie może osierocić faktur
          // ani płatności ani usunąć plików potrzebnych do ich dalszej obsługi.
          if (linkedInvoices.length || linkedPayments.length) {
            console.warn(
              'Pominięto automatyczne trwałe usunięcie realizacji z historią finansową:',
              job.id
            )
            continue
          }

          const filesToDelete = []

          if (job.mainPhoto?.path) {
            filesToDelete.push(job.mainPhoto.path)
          }
          if (job.documents?.material?.path) {
            filesToDelete.push(job.documents.material.path)
          }
          if (job.documents?.assembly?.path) {
            filesToDelete.push(job.documents.assembly.path)
          }
          for (const photo of job.photos || []) {
            if (photo?.path) {
              filesToDelete.push(photo.path)
            }
          }

          for (const path of filesToDelete) {
            try {
              await deleteSupabaseFile(path)
            } catch (fileError) {
              console.error(
                'Nie udało się usunąć starego pliku z kosza:',
                path,
                fileError
              )
            }
          }

          try {
            await hardDeleteSupabaseJob(job.id)
          } catch (deleteError) {
            console.error(
              'Nie udało się trwale usunąć starej realizacje z kosza:',
              job.id,
              deleteError
            )
          }
        }

        if (!cancelled) {
          const remainingTrash = await getDeletedJobs()
          setDeletedJobs(remainingTrash)
        }
      } catch (error) {
        console.error(
          'Nie udało się wyczyścić starego kosza:',
          error
        )
      }
    }

    cleanupOldTrash()

    return () => {
      cancelled = true
    }
  }, [dataAccessReady])


  /*
   * Synchronizacja robót na żywo z Supabase.
   *
   * Supabase wysyła konkretny rekord, który się zmienił.
   * Aktualizujemy tylko tę jedną realizację zamiast pobierać
   * całą tabelę ponownie. Dzięki temu aplikacja nie robi
   * niepotrzebnego przeładowania listy i powinna działać
   * płynniej na telefonie.
   */
  // Signed Storage URLs expire. Refresh them when the PWA returns to
  // the foreground so files continue to open without polling in the background.
  useEffect(() => {
    if (!dataAccessReady) {
      return undefined
    }

    let cancelled = false
    let refreshing = false

    const refreshSignedStorageUrls = async () => {
      if (refreshing) {
        return
      }

      refreshing = true

      try {
        const [remoteJobs, remoteDeletedJobs] = await Promise.all([
          getJobs(),
          getDeletedJobs(),
        ])

        if (cancelled) {
          return
        }

        setJobs(remoteJobs)
        setDeletedJobs(remoteDeletedJobs)
        setSelectedJob((currentSelectedJob) => {
          if (!currentSelectedJob) {
            return currentSelectedJob
          }

          return (
            remoteJobs.find((job) => String(job.id) === String(currentSelectedJob.id)) ||
            remoteDeletedJobs.find((job) => String(job.id) === String(currentSelectedJob.id)) ||
            currentSelectedJob
          )
        })
      } catch (error) {
        console.warn('Nie udało się odświeżyć adresów plików po powrocie do aplikacji:', error)
      } finally {
        refreshing = false
      }
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshSignedStorageUrls()
      }
    }

    window.addEventListener('focus', refreshSignedStorageUrls)
    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      cancelled = true
      window.removeEventListener('focus', refreshSignedStorageUrls)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [dataAccessReady])

  useEffect(() => {

    const normalizeRealtimeJob = (row, existingJob = null) => {

      if (!row || !row.id) {
        return null
      }

      const quantities =
        row.quantities ||
        existingJob?.quantities || {
          mb: 0,
          m2: 0,
          kg: 0,
        }

      const rates =
        row.rates ||
        existingJob?.rates || {
          mb: 0,
          m2: 0,
          kg: 0,
        }

      return {
        ...(existingJob || {}),
        ...row,

        id: row.id,

        name:
          row.name ??
          existingJob?.name ??
          '',

        location:
          row.location ??
          existingJob?.location ??
          'Brak lokalizacji',

        progress:
          Number(
            row.progress ??
            existingJob?.progress ??
            0
          ),

        status:
          row.status ||
          (row.completed ? 'Zakończone' : existingJob?.status || 'W toku'),

        completed:
          typeof row.completed === 'boolean'
            ? row.completed
            : normalizeJobStage({ status: row.status, completed: existingJob?.completed }) === 'Zakończone',

        completedAt:
          row.completed_at ??
          row.completedAt ??
          existingJob?.completedAt ??
          null,

        invoiceNumber:
          row.invoice_number ??
          row.invoiceNumber ??
          existingJob?.invoiceNumber ??
          '',

        invoiceDate:
          row.invoice_date ??
          row.invoiceDate ??
          existingJob?.invoiceDate ??
          null,

        invoiceAmount:
          row.invoice_amount ??
          row.invoiceAmount ??
          existingJob?.invoiceAmount ??
          null,

        paymentDueDate:
          row.payment_due_date ??
          row.paymentDueDate ??
          existingJob?.paymentDueDate ??
          null,

        paidAt:
          row.paid_at ??
          row.paidAt ??
          existingJob?.paidAt ??
          null,

        deletedAt:
          row.deleted_at ??
          row.deletedAt ??
          existingJob?.deletedAt ??
          null,

        quantities: {
          mb:
            Number(
              row.quantity_mb ??
              quantities.mb ??
              quantities.MB ??
              0
            ),

          m2:
            Number(
              row.quantity_m2 ??
              quantities.m2 ??
              quantities.M2 ??
              0
            ),

          kg:
            Number(
              row.quantity_kg ??
              quantities.kg ??
              quantities.KG ??
              0
            ),
        },

        rates: {
          mb:
            Number(
              row.rate_mb ??
              rates.mb ??
              rates.MB ??
              0
            ),

          m2:
            Number(
              row.rate_m2 ??
              rates.m2 ??
              rates.M2 ??
              0
            ),

          kg:
            Number(
              row.rate_kg ??
              rates.kg ??
              rates.KG ??
              0
            ),
        },

        documents:
          row.documents ||
          existingJob?.documents || {
            material: null,
            assembly: null,
          },

        notes:
          Array.isArray(row.notes)
            ? row.notes
            : (existingJob?.notes || []),

        photos:
          Array.isArray(row.photos)
            ? row.photos
            : (existingJob?.photos || []),

        mainPhoto:
          row.mainPhoto ??
          row.main_photo ??
          existingJob?.mainPhoto ??
          null,
      }

    }


    const channel =
      supabase
        .channel('aeroinstal-jobs-realtime')
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'jobs',
          },
          async (payload) => {

            console.log(
              'Supabase Realtime jobs event:',
              payload.eventType,
              payload.new || payload.old
            )


            if (
              payload.eventType === 'DELETE'
            ) {

              const deletedId =
                payload.old?.id

              if (!deletedId) {
                return
              }

              setJobs(
                (currentJobs) =>
                  currentJobs.filter(
                    (job) =>
                      String(job.id) !==
                      String(deletedId)
                  )
              )

              setSelectedJob(
                (currentSelectedJob) =>
                  currentSelectedJob &&
                  String(currentSelectedJob.id) ===
                    String(deletedId)
                    ? null
                    : currentSelectedJob
              )

              return

            }


            if (!payload.new?.id) {
              return
            }


            if (payload.new?.deleted_at) {
              const realtimeDeletedJob = await resolveJobStorageUrls(
                normalizeRealtimeJob(payload.new, null)
              )

              setJobs((currentJobs) =>
                currentJobs.filter(
                  (job) => String(job.id) !== String(payload.new.id)
                )
              )

              setDeletedJobs((currentTrash) => {
                const exists = currentTrash.some(
                  (job) => String(job.id) === String(realtimeDeletedJob.id)
                )

                if (!exists) {
                  return [realtimeDeletedJob, ...currentTrash]
                }

                return currentTrash.map((job) =>
                  String(job.id) === String(realtimeDeletedJob.id)
                    ? realtimeDeletedJob
                    : job
                )
              })

              setSelectedJob((currentSelectedJob) =>
                currentSelectedJob &&
                String(currentSelectedJob.id) === String(payload.new.id)
                  ? null
                  : currentSelectedJob
              )

              return
            }

            const realtimeJob = await resolveJobStorageUrls(
              normalizeRealtimeJob(payload.new, null)
            )

            if (!realtimeJob) {
              return
            }

            setDeletedJobs((currentTrash) =>
              currentTrash.filter(
                (job) => String(job.id) !== String(payload.new?.id)
              )
            )

            setJobs(
              (currentJobs) => {

                const existingJob =
                  currentJobs.find(
                    (job) =>
                      String(job.id) ===
                      String(payload.new.id)
                  ) || null

                const exists =
                  Boolean(existingJob)

                if (!exists) {
                  return [
                    ...currentJobs,
                    realtimeJob,
                  ]
                }

                return currentJobs.map(
                  (job) =>
                    String(job.id) ===
                    String(realtimeJob.id)
                      ? realtimeJob
                      : job
                )

              }
            )


            setSelectedJob(
              (currentSelectedJob) => {

                if (
                  !currentSelectedJob ||
                  String(currentSelectedJob.id) !==
                    String(payload.new.id)
                ) {
                  return currentSelectedJob
                }

                return realtimeJob

              }
            )

          }
        )
        .subscribe((status) => {

          console.log(
            'Supabase Realtime jobs:',
            status
          )

        })


    return () => {

      supabase.removeChannel(channel)

    }

  }, [dataAccessReady])

  /*
   * Nowa realizacja.
   */

  const [newJob, setNewJob] =
    useState({

      name: '',

      location: '',

      clientId: null,

      priority: 'normal',

      quantities: {
        mb: '',
        m2: '',
        kg: '',
      },

      rates: {
        mb: settings.rates.mb,
        m2: settings.rates.m2,
        kg: settings.rates.kg,
      },

    })


  const updateJob = async (
    updatedJob,
    options = {}
  ) => {

    const {
      skipSupabase = false,
    } = options

    if (skipSupabase) {
      setJobs((currentJobs) =>
        currentJobs.map((job) =>
          String(job.id) === String(updatedJob.id) ? updatedJob : job
        )
      )
      setSelectedJob(updatedJob)
      return true
    }

    try {
      // Rekord zwrócony przez Supabase jest źródłem prawdy po zapisie.
      // Dzięki temu stan aplikacji nie zostaje ze starszymi ilościami,
      // gdy zdarzenie Realtime lub odświeżenie dotrze równolegle.
      const savedJob = await updateSupabaseJob(updatedJob)

      setJobs((currentJobs) =>
        currentJobs.map((job) =>
          String(job.id) === String(savedJob.id) ? savedJob : job
        )
      )
      setSelectedJob((currentSelectedJob) =>
        currentSelectedJob &&
        String(currentSelectedJob.id) === String(savedJob.id)
          ? savedJob
          : currentSelectedJob
      )

      console.log(
        'Realizacja została zaktualizowana w Supabase:',
        savedJob.name
      )

      return true

    } catch (error) {

      console.error(
        'Nie udało się zaktualizować realizacje w Supabase:',
        error
      )

      showCustomAlert(
        'Realizacja została zmieniona lokalnie, ale nie udało się zapisać zmiany w Supabase.'
      )

      return false

    }

  }


  const deleteJob = async (jobToDelete) => {

    if (!jobToDelete?.id) {
      return
    }

    const confirmed = await showCustomConfirm(
      `Czy przenieść realizację „${jobToDelete.name || ''}” do kosza?\n\nRealizacja zostanie ukryta z listy. Zwykłe realizacje są automatycznie czyszczone po 30 dniach, natomiast realizacje z fakturą lub płatnościami pozostają zachowane.`
    )

    if (!confirmed) {
      return
    }

    const isLocalSeedJob =
      typeof jobToDelete.id === 'number'

    if (isLocalSeedJob) {
      setJobs((currentJobs) =>
        currentJobs.filter(
          (job) => String(job.id) !== String(jobToDelete.id)
        )
      )

      setDeletedJobs((currentTrash) => [
        {
          ...jobToDelete,
          deletedAt: new Date().toISOString(),
        },
        ...currentTrash,
      ])

      setSelectedJob(null)

      showCustomAlert(
        'Realizacja została przeniesiona do kosza. Możesz ją przywrócić przez 30 dni.'
      )

      return
    }

    try {
      const savedDeletedJob =
        await softDeleteSupabaseJob(jobToDelete.id)

      setJobs((currentJobs) =>
        currentJobs.filter(
          (job) => String(job.id) !== String(jobToDelete.id)
        )
      )

      setDeletedJobs((currentTrash) => [
        savedDeletedJob,
        ...currentTrash.filter(
          (job) => String(job.id) !== String(savedDeletedJob.id)
        ),
      ])

      setSelectedJob(null)

      console.log(
        'Realizacja została przeniesiona do kosza:',
        savedDeletedJob.name
      )

      showCustomAlert(
        'Realizacja została przeniesiona do kosza. Możesz ją przywrócić przez 30 dni.'
      )

    } catch (error) {
      console.error(
        'Nie udało się przenieść realizacje do kosza:',
        error
      )

      showCustomAlert(
        'Nie udało się przenieść realizacje do kosza. Spróbuj ponownie.'
      )
    }
  }


  const restoreJobFromTrash = async (jobToRestore) => {

    if (!jobToRestore?.id) {
      return
    }

    const confirmed = await showCustomConfirm(
      `Przywrócić realizację „${jobToRestore.name || ''}” do aktywnych?`
    )

    if (!confirmed) {
      return
    }

    const isLocalSeedJob =
      typeof jobToRestore.id === 'number'

    if (isLocalSeedJob) {
      const restoredJob = {
        ...jobToRestore,
        deletedAt: null,
      }

      setDeletedJobs((currentTrash) =>
        currentTrash.filter(
          (job) => String(job.id) !== String(jobToRestore.id)
        )
      )

      setJobs((currentJobs) => [
        restoredJob,
        ...currentJobs,
      ])

      showCustomAlert('Realizacja została przywrócona.')
      return
    }

    try {
      const restoredJob =
        await restoreSupabaseJob(jobToRestore.id)

      setDeletedJobs((currentTrash) =>
        currentTrash.filter(
          (job) => String(job.id) !== String(jobToRestore.id)
        )
      )

      setJobs((currentJobs) => [
        restoredJob,
        ...currentJobs.filter(
          (job) => String(job.id) !== String(restoredJob.id)
        ),
      ])

      console.log(
        'Realizacja została przywrócona:',
        restoredJob.name
      )

      showCustomAlert('Realizacja została przywrócona do aktywnych.')

    } catch (error) {
      console.error(
        'Nie udało się przywrócić realizacje:',
        error
      )

      showCustomAlert(
        'Nie udało się przywrócić realizacje. Spróbuj ponownie.'
      )
    }
  }


  const permanentlyDeleteJob = async (jobToDelete) => {

    if (!jobToDelete?.id) {
      return
    }

    const confirmed = await showCustomConfirm(
      `Usunąć realizację „${jobToDelete.name || ''}” na zawsze?\n\nTej operacji nie będzie można cofnąć. Realizacje z fakturą lub historią płatności nie można trwale usunąć.`
    )

    if (!confirmed) {
      return
    }

    const isLocalSeedJob =
      typeof jobToDelete.id === 'number'

    if (isLocalSeedJob) {
      setDeletedJobs((currentTrash) =>
        currentTrash.filter(
          (job) => String(job.id) !== String(jobToDelete.id)
        )
      )

      showCustomAlert('Realizacja została trwale usunięta.')
      return
    }

    try {
      const [jobPayments, allInvoices] = await Promise.all([
        getJobPayments(jobToDelete.id),
        getInvoices(),
      ])
      const linkedPayments = jobPayments.filter(
        (payment) => String(payment.jobId || '') === String(jobToDelete.id)
      )
      const linkedInvoices = allInvoices.filter(
        (invoice) => invoiceBelongsToJob(invoice, jobToDelete.id)
      )

      if (linkedInvoices.length || linkedPayments.length) {
        showCustomAlert(
          'Nie można trwale usunąć tej realizacji. Jest powiązana z fakturą lub historią płatności. Najpierw usuń lub rozlicz te powiązania.'
        )
        return
      }

      const filesToDelete = []

      if (jobToDelete.mainPhoto?.path) {
        filesToDelete.push(jobToDelete.mainPhoto.path)
      }

      if (jobToDelete.documents?.material?.path) {
        filesToDelete.push(jobToDelete.documents.material.path)
      }

      if (jobToDelete.documents?.assembly?.path) {
        filesToDelete.push(jobToDelete.documents.assembly.path)
      }

      for (const photo of jobToDelete.photos || []) {
        if (photo?.path) {
          filesToDelete.push(photo.path)
        }
      }

      for (const path of filesToDelete) {
        try {
          await deleteSupabaseFile(path)
        } catch (fileError) {
          console.error(
            'Nie udało się usunąć pliku ze Storage:',
            path,
            fileError
          )
        }
      }

      await hardDeleteSupabaseJob(jobToDelete.id)

      setDeletedJobs((currentTrash) =>
        currentTrash.filter(
          (job) => String(job.id) !== String(jobToDelete.id)
        )
      )

      showCustomAlert('Realizacja została trwale usunięta.')

    } catch (error) {
      console.error(
        'Nie udało się trwale usunąć realizacje:',
        error
      )

      showCustomAlert(
        'Nie udało się trwale usunąć realizacje. Spróbuj ponownie.'
      )
    }
  }



  const openInvoiceCreatorForJob = (job) => {
    if (!job?.id) return
    setSelectedJob(null)
    setInvoiceToOpen(null)
    setInvoiceJobToCreate(job.id)
    setActivePage('invoices')
  }

  const openInvoiceFromJob = (invoice) => {
    if (!invoice?.id) return
    setSelectedJob(null)
    setInvoiceJobToCreate(null)
    setInvoiceToOpen(invoice.id)
    setActivePage('invoices')
  }

  const handleCreateOffer = async (draft) => {
    const saved = await createOffer({
      ...draft,
      total: (
        (parseDecimal(draft.quantities?.mb) * parseDecimal(draft.rates?.mb)) +
        (parseDecimal(draft.quantities?.m2) * parseDecimal(draft.rates?.m2)) +
        (parseDecimal(draft.quantities?.kg) * parseDecimal(draft.rates?.kg))
      ),
    })
    setOffers((current) => [saved, ...current.filter((offer) => String(offer.id) !== String(saved.id))])
    return saved
  }

  const handleUpdateOffer = async (draft) => {
    const saved = await updateOffer(draft)
    setOffers((current) => current.map((offer) => String(offer.id) === String(saved.id) ? saved : offer))
    return saved
  }

  const handleDeleteOffer = async (id) => {
    await deleteOffer(id)
    setOffers((current) => current.filter((offer) => String(offer.id) !== String(id)))
  }

  const handleConvertOfferToJob = async (offer) => {
    if (!offer?.id || offer.convertedJobId) return

    const job = {
      id: Date.now(),
      name: offer.name || '',
      location: offer.location || 'Brak lokalizacji',
      clientId: offer.clientId || null,
      priority: 'normal',
      status: 'W toku',
      progress: 0,
      completed: false,
      completedAt: null,
      invoiceNumber: '',
      invoiceDate: null,
      invoiceAmount: null,
      paymentDueDate: null,
      paidAt: null,
      quantities: {
        mb: Number(offer.quantities?.mb || 0),
        m2: Number(offer.quantities?.m2 || 0),
        kg: Number(offer.quantities?.kg || 0),
      },
      rates: {
        mb: Number(offer.rates?.mb || 0),
        m2: Number(offer.rates?.m2 || 0),
        kg: Number(offer.rates?.kg || 0),
      },
      documents: { material: null, assembly: null },
      notes: offer.scope || offer.notes ? [{
        id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
        text: [offer.scope, offer.notes].filter(Boolean).join('\\n\\n'),
        done: false,
        createdAt: new Date().toISOString(),
      }] : [],
      photos: [],
      mainPhoto: null,
    }

    let savedJob = null

    try {
      savedJob = await createSupabaseJob(job)
      const savedOffer = await updateOffer({
        ...offer,
        convertedJobId: savedJob.id,
      })

      setJobs((current) => [savedJob, ...current])
      setOffers((current) => current.map((item) => String(item.id) === String(savedOffer.id) ? savedOffer : item))
      showCustomAlert('Oferta została zamieniona na realizację. Realizacja trafiła do realizacji.')
    } catch (error) {
      // Jeżeli realizacja została utworzona, ale aktualizacja oferty się nie udała,
      // usuwamy osieroconą realizację. Na tym etapie nie ma jeszcze faktury ani płatności.
      if (savedJob?.id) {
        try {
          await hardDeleteSupabaseJob(savedJob.id)
        } catch (rollbackError) {
          console.error('Nie udało się wycofać osieroconej realizacji po błędzie konwersji oferty:', rollbackError)
        }
      }

      console.error('Nie udało się utworzyć realizacje z oferty:', error)
      showCustomAlert('Nie udało się utworzyć realizacje z oferty. Spróbuj ponownie.')
    }
  }


  const createJob = async () => {

    if (
      !newJob.name.trim()
    ) {

      showCustomAlert(
        'Podaj nazwę realizacje.'
      )

      return

    }


    const job = {

      id: Date.now(),

      name:
        capitalizeWordsForSave(newJob.name),

      location:
        capitalizeWordsForSave(newJob.location) ||
        'Brak lokalizacji',

      clientId:
        newJob.clientId || null,

      priority:
        newJob.priority || 'normal',

      plannedEndDate:
        newJob.plannedEndDate || null,

      status: 'W toku',

      progress: 0,

      completed: false,

      completedAt: null,

      invoiceNumber: '',

      invoiceDate: null,

      invoiceAmount: null,

      paymentDueDate: null,

      paidAt: null,

      quantities: {

        mb:
          parseDecimal(
            newJob.quantities.mb
          ) || 0,

        m2:
          parseDecimal(
            newJob.quantities.m2
          ) || 0,

        kg:
          parseDecimal(
            newJob.quantities.kg
          ) || 0,

      },

      rates: {

        mb:
          parseDecimal(
            newJob.rates.mb
          ) || 0,

        m2:
          parseDecimal(
            newJob.rates.m2
          ) || 0,

        kg:
          parseDecimal(
            newJob.rates.kg
          ) || 0,

      },

      documents: {

        material: null,

        assembly: null,

      },

      notes: [],

      photos: [],

      mainPhoto: null,

    }


    /*
     * Najpierw zapisujemy realizację do Supabase.
     * Dzięki temu prawdziwym identyfikatorem realizacje
     * staje się UUID z bazy.
     */
    let savedJob

    try {

      savedJob =
        await createSupabaseJob(
          job
        )

      console.log(
        'Nowa realizacja zapisana w Supabase:',
        savedJob
      )

    } catch (error) {

      console.error(
        'Nie udało się zapisać nowej realizacje w Supabase:',
        error
      )

      showCustomAlert(
        'Nie udało się zapisać realizacje w Supabase. Realizacja nie została utworzona.'
      )

      return

    }


    /*
     * Zachowujemy lokalne dane dokumentów,
     * zdjęć i notatek. Na tym etapie są one jeszcze
     * obsługiwane przez obecną aplikację.
     *
     * Z Supabase bierzemy UUID jako ID realizacje.
     */
    const finalJob = {

      ...job,

      id:
        savedJob.id,

    }


    setJobs(
      (currentJobs) => [

        ...currentJobs,

        finalJob,

      ]
    )


    setNewJob({

      name: '',

      location: '',

      clientId: null,

      quantities: {

        mb: '',
        m2: '',
        kg: '',

      },

      rates: {

        mb: settings.rates.mb,
        m2: settings.rates.m2,
        kg: settings.rates.kg,

      },

    })


    setAddingJob(false)

    setActivePage('jobs')

  }




  useEffect(() => {
    if (!dataAccessReady) return

    let cancelled = false

    const loadOrganizationContext = async () => {
      try {
        const { data, error } = await supabase
          .from('organizations')
          .select('id,name,short_name,nip,regon,address,email,bank_account')
          .maybeSingle()
        if (error) throw error
        if (cancelled || !data) return

        setSettings((current) => {
          const localCompany = current.company || {}
          const restoredCompany = {
            shortName: data.short_name || data.name || localCompany.shortName || '',
            name: data.name || localCompany.name || '',
            nip: data.nip || localCompany.nip || '',
            regon: data.regon || localCompany.regon || '',
            address: data.address || localCompany.address || '',
            email: data.email || localCompany.email || authSession?.user?.email || '',
            bankAccount: data.bank_account || localCompany.bankAccount || '',
          }

          // Jeżeli migracja organizacji nie przeniosła jeszcze któregoś pola,
          // zachowujemy istniejące dane z lokalnych ustawień zamiast je wyzerować.
          return {
            ...current,
            company: restoredCompany,
          }
        })
      } catch (error) {
        console.error('Nie udało się wczytać firmy zalogowanego użytkownika:', error)
      }
    }

    const loadOrganizationMembers = async () => {
      try {
        const { data, error } = await supabase
          .from('organization_members')
          .select('user_id,organization_id,role,display_name,email,created_at,hourly_rate')
          .order('created_at', { ascending: true })
        if (error) throw error
        if (!cancelled) setOrganizationMembers(data || [])
      } catch (error) {
        console.error('Nie udało się wczytać członków firmy:', error)
        if (!cancelled) setOrganizationMembers([])
      }
    }

    loadOrganizationContext()
    loadOrganizationMembers()

    return () => { cancelled = true }
  }, [dataAccessReady, authSession])

  if (!authChecked || !authOrganizationChecked || (!authSession && deviceLoading)) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: '#f5f9fd', color: '#68758a' }}>
        Sprawdzam dostęp…
      </div>
    )
  }

if (!authSession && !deviceUser && deviceAuthError && getLocalDeviceUser()) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', background: '#f4f8fc' }}>
        <div style={{ width: '100%', maxWidth: '520px', background: '#fff', borderRadius: '24px', padding: '28px', boxShadow: '0 18px 55px rgba(15, 48, 90, 0.12)', border: '1px solid #e4ebf2' }}>
          <div style={{ fontSize: '13px', fontWeight: 800, letterSpacing: '0.08em', color: '#168fe5', marginBottom: '8px' }}>AEROINSTAL</div>
          <h2 style={{ margin: '0 0 10px', color: '#12234f' }}>Przywracanie starego urządzenia</h2>
          <p style={{ color: '#64748b', lineHeight: 1.55, marginTop: 0 }}>Telefon ma zapisany dostęp Łukasza, ale serwer nie rozpoznał jego identyfikatora.</p>
          <div style={{ margin: '18px 0', padding: '14px', borderRadius: '14px', background: '#f6f9fc', border: '1px solid #dce6ef', wordBreak: 'break-all', fontFamily: 'monospace', fontSize: '13px', color: '#334155' }}>{deviceId}</div>
          <div style={{ marginBottom: '18px', padding: '13px 14px', borderRadius: '12px', background: '#fff7ed', color: '#9a3412', fontSize: '14px', lineHeight: 1.45 }}>{deviceAuthError}</div>
          <button type="button" onClick={retryLegacyDeviceAuthentication} disabled={deviceLoading} style={{ width: '100%', minHeight: '50px', border: 'none', borderRadius: '14px', background: '#168fe5', color: '#fff', fontWeight: 800, fontSize: '16px' }}>{deviceLoading ? 'Sprawdzam…' : 'Spróbuj ponownie'}</button>
        </div>
      </div>
    )
  }

  if (!authSession && !deviceUser) {
    return <AuthPage />
  }

if (authSession && !authOrganizationId) {

    return <AuthPage session={authSession} recovery={authRecovery} />
  }

  if (selectedJob) {
return (
      <>
        <JobDetails

          job={
            selectedJob
          }

          clients={clients}

          company={settings.company}
          invoices={invoices}
          organizationMembers={organizationMembers}
          onCreateInvoice={openInvoiceCreatorForJob}
          onOpenInvoice={openInvoiceFromJob}

          onBack={() =>
            setSelectedJob(null)
          }

          onUpdate={
            updateJob
          }

          onDelete={
            deleteJob
          }

        />
      </>
    )

  }


  if (addingJob) {

    return (
      <>
        <NewJobPage

          newJob={
            newJob
          }

          setNewJob={
            setNewJob
          }

          settings={
            settings
          }

          clients={clients}

          onBack={() =>
            setAddingJob(false)
          }

          onCreate={
            createJob
          }

        />
      </>
    )

  }


  return (

    <div className="app">

      <header className="main-header">

        <img

          src={logo}

          className="app-logo"

          alt={settings.company?.shortName || 'Aeroinstal'}

          title={settings.company?.shortName || 'Aeroinstal'}

        />

      </header>


      <main className="content">

        {activePage === 'start' && (

          <StartPage

            jobs={
              jobs
            }

            invoices={invoices}

            allJobPayments={dashboardJobPayments}

            onOpenFinance={() => setActivePage('finance')}

            clients={clients}

            onOpenJob={
              setSelectedJob
            }

            generalReminders={generalReminders}

            generalRemindersLoading={generalRemindersLoading}

            onAddGeneralReminder={addGeneralReminder}

            onToggleGeneralReminder={toggleGeneralReminder}

            onDeleteGeneralReminder={deleteGeneralReminder}

            onToggleJobTask={toggleJobTask}

            onJobs={(tab) => {
              setActivePage('jobs')
              window.setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('aeroinstal-open-jobs-tab', {
                    detail: tab || 'all',
                  })
                )
              }, 0)
            }}

          />

        )}


        {activePage === 'calendar' && (
          <CalendarPage jobs={jobs} organizationId={authOrganizationId} organizationMembers={organizationMembers} onOpenJob={setSelectedJob} onUpdateJob={updateJob} />
        )}

        {activePage === 'jobs' && (

          <JobsErrorBoundary>
            <JobsPage

            jobs={
              jobs
            }

            clients={
              clients
            }

            invoices={invoices}

            onOpenJob={
              setSelectedJob
            }

            onToggleJobTask={toggleJobTask}

            onAddJob={() =>
              setAddingJob(true)
            }

            deletedJobs={
              deletedJobs
            }

            onRestoreJob={
              restoreJobFromTrash
            }

            onPermanentDeleteJob={
              permanentlyDeleteJob
            }

          />
          </JobsErrorBoundary>

        )}


        {activePage === 'offers' && (
          <Suspense fallback={<p aria-live="polite">Wczytywanie ofert…</p>}>
            <OffersPage
              offers={offers}
              clients={clients}
              settings={settings}
              onCreate={handleCreateOffer}
              onUpdate={handleUpdateOffer}
              onDelete={handleDeleteOffer}
              onConvertToJob={handleConvertOfferToJob}
              onAlert={showCustomAlert}
              onConfirm={showCustomConfirm}
            />
          </Suspense>
        )}


        {activePage === 'clients' && (
          <Suspense fallback={<p aria-live="polite">Wczytywanie klientów…</p>}>
            <ClientsPage
              clients={clients}
              settings={settings}
              jobs={jobs}
              onRefresh={loadClients}
              onAlert={showCustomAlert}
              onConfirm={showCustomConfirm}
              onOpenJob={setSelectedJob}
            />
          </Suspense>
        )}


        {activePage === 'invoices' && (
          <Suspense fallback={<p aria-live="polite">Wczytywanie faktur…</p>}>
            <InvoicesPage
              invoices={invoices}
              jobs={jobs}
              clients={clients}
              settings={settings}
              prefillJobId={invoiceJobToCreate}
              openInvoiceId={invoiceToOpen}
              onPrefillConsumed={() => setInvoiceJobToCreate(null)}
              onOpenConsumed={() => setInvoiceToOpen(null)}
              onAlert={showCustomAlert}
              onConfirm={showCustomConfirm}
            />
          </Suspense>
        )}

        {activePage === 'finance' && (

          <FinancePage
            jobs={jobs}
            organizationMembers={organizationMembers}
            dataAccessReady={dataAccessReady}
            settings={settings}
            clients={clients}
            invoices={invoices}
            onOpenJob={setSelectedJob}
            onOpenJobs={(tab = 'all') => {
              setSelectedJob(null)
              setInvoiceJobToCreate(null)
              setInvoiceToOpen(null)
              setActivePage('jobs')
              window.setTimeout(() => {
                window.dispatchEvent(new CustomEvent('aeroinstal-open-jobs-tab', { detail: tab }))
              }, 0)
            }}
            onOpenInvoices={() => {
              setSelectedJob(null)
              setInvoiceJobToCreate(null)
              setInvoiceToOpen(null)
              setActivePage('invoices')
            }}
            onOpenInvoice={(invoiceId) => {
              if (!invoiceId) return
              setSelectedJob(null)
              setInvoiceJobToCreate(null)
              setInvoiceToOpen(invoiceId)
              setActivePage('invoices')
            }}
          />

        )}


        {activePage === 'settings' && (

          <SettingsPage
            settings={settings}
            setSettings={setSettings}
            authSession={authSession}
            authOrganizationId={authOrganizationId}
          />

        )}

      </main>


      <BottomNavigation

        activePage={
          activePage
        }

        onChange={
          setActivePage
        }

      />

    </div>

  )

}


/* =====================================================
   START
   ===================================================== */

function StartPage({
  jobs,
  invoices = [],
  allJobPayments = [],
  onOpenJob,
  onJobs,
  generalReminders,
  generalRemindersLoading,
  onAddGeneralReminder,
  onToggleGeneralReminder,
  onDeleteGeneralReminder,
  onToggleJobTask,
}) {
  const activeJobs = jobs.filter((job) => normalizeJobStage(job) === 'W toku')
  const completedJobs = jobs.filter((job) => normalizeJobStage(job) === 'Zakończone')
  const activeValue = activeJobs.reduce((sum, job) => sum + calculateTotal(job), 0)
  const completedValue = completedJobs.reduce((sum, job) => sum + calculateTotal(job), 0)
  const today = getTodayString()

  // Do zapłaty = suma (brutto faktury - suma wpłat) dla faktur,
  // które nie są Zapłacona. Anulowane faktury nie są należnością.
  const dashboardPaidByInvoice = new Map()
  invoices.forEach((invoice) => {
    const payments = allJobPayments
      .filter((payment) => String(payment.invoiceId || '') === String(invoice.id))
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    const paid = invoice.jobId
      ? payments
      : Math.max(payments, Number(invoice.paidAmount || 0))
    dashboardPaidByInvoice.set(String(invoice.id), Math.max(0, paid))
  })

  const dashboardInvoicesByJob = new Map()
  invoices.forEach((invoice) => {
    if (!invoice.jobId || invoice.status === 'Anulowana') return
    const key = String(invoice.jobId)
    const current = dashboardInvoicesByJob.get(key) || []
    current.push(invoice)
    dashboardInvoicesByJob.set(key, current)
  })

  dashboardInvoicesByJob.forEach((jobInvoices, jobId) => {
    const unassigned = allJobPayments
      .filter((payment) => String(payment.jobId) === String(jobId) && !payment.invoiceId)
      .sort((a, b) => String(a.paidAt || '').localeCompare(String(b.paidAt || '')))

    let remaining = unassigned.reduce((sum, payment) => sum + Number(payment.amount || 0), 0)

    const sorted = [...jobInvoices].sort((a, b) => {
      const dateCompare = String(a.issueDate || '').localeCompare(String(b.issueDate || ''))
      if (dateCompare !== 0) return dateCompare
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
    })

    sorted.forEach((invoice) => {
      const gross = Math.max(0, Number(invoice.grossAmount || 0))
      const already = Math.min(gross, Math.max(0, Number(dashboardPaidByInvoice.get(String(invoice.id)) || 0)))
      const legacy = Math.min(Math.max(0, gross - already), Math.max(0, remaining))
      dashboardPaidByInvoice.set(String(invoice.id), already + legacy)
      remaining = Math.max(0, remaining - legacy)
    })
  })

  const dashboardReceivables = invoices
    .filter((invoice) => invoice.status !== 'Zapłacona' && invoice.status !== 'Anulowana' && Number(invoice.grossAmount || 0) > 0)
    .map((invoice) => {
      const paid = Math.max(0, Number(dashboardPaidByInvoice.get(String(invoice.id)) || 0))
      const remaining = getInvoiceRemaining({
        ...invoice,
        paidAmount: paid,
      })
      return {
        invoice,
        remaining,
        overdue: Boolean(remaining > 0.01 && invoice.dueDate && invoice.dueDate < today),
      }
    })
    .filter((item) => item.remaining > 0.01)

  const dashboardReceivablesGross = dashboardReceivables.reduce((sum, item) => sum + item.remaining, 0)

  const pendingGeneral = (generalReminders || []).filter((item) => !item.done)

  const todayItems = [
    ...pendingGeneral.map((reminder) => ({
      id: 'general-' + reminder.id,
      type: 'general',
      text: reminder.text,
      date: reminder.date,
      overdue: Boolean(reminder.date && reminder.date < today),
      job: null,
      taskId: null,
    })),
    ...activeJobs.flatMap((job) =>
      (Array.isArray(job.notes) ? job.notes : [])
        .filter((task) => task && !task.done)
        .map((task) => ({
          id: 'task-' + job.id + '-' + task.id,
          type: 'job',
          text: task.text,
          date: task.date,
          overdue: Boolean(task.date && task.date < today),
          job,
          taskId: task.id,
        }))
    ),
  ]
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1
      if (!a.date && b.date) return 1
      if (a.date && !b.date) return -1
      return String(a.date || '').localeCompare(String(b.date || ''))
    })
    .slice(0, 8)

  return (
    <>
      <section>
        <div className="section-title">
          <h2>Wartość robót</h2>
        </div>

        <div className="dashboard-value-grid">
          <div className="detail-card dashboard-value-card">
            <span>W toku</span>
            <strong>{formatMoney(activeValue)} <small>netto</small></strong>
          </div>
          <div className="detail-card dashboard-value-card">
            <span>Zakończone</span>
            <strong>{formatMoney(completedValue)} <small>netto</small></strong>
          </div>
          <div className="detail-card dashboard-value-card dashboard-value-card-payable">
            <span>Do zapłaty</span>
            <strong>{formatMoney(dashboardReceivablesGross)} <small>brutto</small></strong>
          </div>
        </div>
      </section>

      <section className="dashboard-today-section">
        <div className="dashboard-today-header">
          <div className="dashboard-section-heading">
            <div className="small-label">DZISIAJ</div>
            <h2>Do zrobienia</h2>
          </div>
          <span className="dashboard-count-pill">{formatDisplayNumber(todayItems.length)}</span>
        </div>

        <div className="dashboard-today-list">
          {todayItems.map((item) => (
            <div className={'dashboard-today-row' + (item.overdue ? ' dashboard-today-row-overdue' : '')} key={item.id}>
              <button
                type="button"
                className="dashboard-today-check"
                onClick={() => item.type === 'general'
                  ? onToggleGeneralReminder(pendingGeneral.find((reminder) => String(reminder.id) === String(item.id.replace('general-', ''))))
                  : onToggleJobTask?.(item.job, item.taskId)}
                aria-label="Oznacz jako wykonane"
              >
                {item.overdue ? '!' : '✓'}
              </button>

              <button
                type="button"
                className="dashboard-today-main"
                onClick={() => item.job
                  ? onOpenJob(item.job)
                  : document.querySelector('.general-reminders-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              >
                <strong>{item.text || 'Bez nazwy zadania'}</strong>
                <span>
                  {item.job
                    ? <><Wrench size={13} strokeWidth={1.75} aria-hidden="true" /> {capitalizeDisplay(item.job.name)}</>
                    : <><Bell size={13} strokeWidth={1.75} aria-hidden="true" /> Ogólne przypomnienie</>}
                  {item.date ? ' • ' + (item.overdue ? 'zaległe • ' : '') + formatDate(item.date) : ''}
                </span>
              </button>

              <span className={item.type === 'job' ? 'dashboard-today-type dashboard-today-type-job' : 'dashboard-today-type'}>
                {item.type === 'job' ? 'REALIZACJA' : 'OGÓLNE'}
              </span>
            </div>
          ))}

          {todayItems.length === 0 && (
            <div className="dashboard-today-empty">
              <span>✓</span>
              <strong>Na dziś wszystko zrobione</strong>
              <small>Brak otwartych zadań i przypomnień.</small>
            </div>
          )}
        </div>
      </section>

      <section>
        <div className="section-title">
          <h2>W toku</h2>
          <button className="section-link" onClick={() => onJobs('active')}>Wszystkie</button>
        </div>

        <div className="jobs">
          {activeJobs.length === 0 && <div className="detail-card">Brak realizacji w toku.</div>}
          {[...activeJobs]
            .sort((a, b) => {
              const priorityOrder = { urgent: 3, high: 2, normal: 1 }
              const aPriority = priorityOrder[String(a.priority || 'normal').toLowerCase()] || 1
              const bPriority = priorityOrder[String(b.priority || 'normal').toLowerCase()] || 1
              if (bPriority !== aPriority) return bPriority - aPriority
              return Number(b.progress || 0) - Number(a.progress || 0)
            })
            .slice(0, 5)
            .map((job) => (
              <JobCard key={job.id} job={job} invoices={invoices} onClick={() => onOpenJob(job)} onToggleTask={onToggleJobTask} />
            ))}
          {activeJobs.length > 5 && (
            <button className="section-link section-link-centered" onClick={() => onJobs('active')}>
              Pokaż wszystkie w toku ({formatDisplayNumber(activeJobs.length)})
            </button>
          )}
        </div>
      </section>

      <section className="general-reminders-section">
        <div className="section-title">
          <div className="dashboard-section-heading">
            <div className="small-label">OGÓLNE</div>
            <h2>Przypomnienia</h2>
          </div>
          <span className="dashboard-count-pill">{formatDisplayNumber(pendingGeneral.length)}</span>
        </div>

        {pendingGeneral.some((item) => item.date && item.date < today) && (
          <div className="general-reminders-alert">
            <span>!</span>
            <strong>Zaległe: {formatDisplayNumber(pendingGeneral.filter((item) => item.date && item.date < today).length)}</strong>
          </div>
        )}

        <div className="general-reminders-card">
          <div className="general-reminders-list">
            {generalRemindersLoading && <div className="general-reminder-empty">Wczytywanie…</div>}

            {!generalRemindersLoading && pendingGeneral.length === 0 && (
              <div className="general-reminder-empty">
                <span className="general-reminder-empty-icon">✓</span>
                <strong>Brak ogólnych przypomnień</strong>
                <span>Dodaj rzecz, o której nie chcesz zapomnieć.</span>
              </div>
            )}

            {pendingGeneral.map((reminder) => {
              const overdue = reminder.date && reminder.date < today
              return (
                <div className={overdue ? 'general-reminder-row overdue' : 'general-reminder-row'} key={reminder.id}>
                  <button type="button" className="general-reminder-checkbox" aria-label="Oznacz jako wykonane" onClick={() => onToggleGeneralReminder(reminder)} />
                  <button type="button" className="general-reminder-main" onClick={() => onToggleGeneralReminder(reminder)}>
                    <strong>{reminder.text}</strong>
                    {reminder.date && <span>{overdue ? 'Zaległe • ' : ''}{formatDate(reminder.date)}</span>}
                  </button>
                  <button type="button" className="general-reminder-delete" aria-label="Usuń przypomnienie" onClick={() => onDeleteGeneralReminder(reminder)}>×</button>
                </div>
              )
            })}
          </div>
          <GeneralReminderForm onAdd={onAddGeneralReminder} />
        </div>
      </section>

      <section>
        <div className="section-title">
          <h2>Ostatnio zakończone</h2>
          <button className="section-link" onClick={onJobs}>Realizacje</button>
        </div>

        <div className="jobs">
          {completedJobs.length === 0 && <div className="detail-card">Brak zakończonych realizacji.</div>}
          {[...completedJobs]
            .sort((a, b) => String(b.completedAt || '').localeCompare(String(a.completedAt || '')))
            .slice(0, 3)
            .map((job) => (
              <JobCard key={job.id} job={job} invoices={invoices} onClick={() => onOpenJob(job)} onToggleTask={onToggleJobTask} />
            ))}
        </div>
      </section>
    </>
  )
}


function GeneralReminderForm({ onAdd }) {
  const [text, setText] = useState('')
  const [date, setDate] = useState('')
  const [open, setOpen] = useState(false)

  const submit = async () => {
    if (!text.trim()) return
    await onAdd({ text, date })
    setText('')
    setDate('')
    setOpen(false)
  }

  if (!open) {
    return (
      <button
        type="button"
        className="general-reminder-add-button"
        onClick={() => setOpen(true)}
      >
        <span>＋</span>
        Dodaj przypomnienie
      </button>
    )
  }

  return (
    <div className="general-reminder-form">
      <div className="general-reminder-form-title">Nowe przypomnienie</div>
      <input
        type="text"
        className="general-reminder-input"
        placeholder="Co trzeba zrobić?"
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
      />
      <div className="general-reminder-date-row">
        <input
          type="date"
          className="general-reminder-input"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <button
          type="button"
          className="general-reminder-cancel"
          onClick={() => {
            setOpen(false)
            setText('')
            setDate('')
          }}
        >
          Anuluj
        </button>
        <button
          type="button"
          className="general-reminder-save"
          disabled={!text.trim()}
          onClick={submit}
        >
          ✓ Zapisz
        </button>
      </div>
    </div>
  )
}


/* =====================================================
   WEATHER
   ===================================================== */

function WeatherCard() {

  const [weather, setWeather] =
    useState(null)


  const [weatherError, setWeatherError] =
    useState(false)


  useEffect(() => {

    const loadWeather =
      async () => {

        try {

          const response =
            await fetch(

              'https://api.open-meteo.com/v1/forecast?latitude=54.3520&longitude=18.6466&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=Europe%2FWarsaw&forecast_days=5'

            )


          if (
            !response.ok
          ) {

            throw new Error(
              'Weather error'
            )

          }


          const data =
            await response.json()


          setWeather(
            data
          )


        } catch (error) {

          console.error(
            error
          )

          setWeatherError(
            true
          )

        }

      }


    loadWeather()

  }, [])


  const today =
    getTodayString()


  return (

    <div className="weather-card">

      <div className="weather-main">

        <span className="weather-icon">

          {weather
            ? getWeatherIcon(
                weather.current.weather_code
              )
            : '🌤️'
          }

        </span>


        <strong>

          {weather

            ? `${Math.round(
                weather.current.temperature_2m
              )}°C`

            : '--'

          }

        </strong>

      </div>


      <div className="weather-location">

        <strong>
          Gdańsk
        </strong>

        <span>

          {weather

            ? getWeatherDescription(
                weather.current.weather_code
              )

            : weatherError
              ? 'Brak danych'
              : 'Pobieranie...'

          }

        </span>

      </div>


      <div className="weather-date">

        <strong>
          Dzisiaj
        </strong>

        <span>
          {formatWeatherDate(
            today
          )}
        </span>

      </div>


      {weather && (

        <div className="weather-forecast">

          {weather.daily.time.map(
            (date, index) => (

              <div
                className="forecast-day"
                key={
                  date
                }
              >

                <span>
                  {index === 0
                    ? 'Dziś'
                    : getDayName(date)
                  }
                </span>


                <span className="forecast-icon">

                  {getWeatherIcon(
                    weather.daily.weather_code[index]
                  )}

                </span>


                <strong>
                  {Math.round(
                    weather.daily.temperature_2m_max[index]
                  )}°
                </strong>


                <small>
                  {Math.round(
                    weather.daily.temperature_2m_min[index]
                  )}°
                </small>

              </div>

            )
          )}

        </div>

      )}

    </div>

  )

}


function getWeatherIcon(code) {

  if (
    code === 0
  )
    return '☀️'

  if (
    code === 1 ||
    code === 2
  )
    return '🌤️'

  if (
    code === 3
  )
    return '☁️'

  if (
    code === 45 ||
    code === 48
  )
    return '🌫️'

  if (
    code >= 51 &&
    code <= 57
  )
    return '🌦️'

  if (
    code >= 61 &&
    code <= 67
  )
    return '🌧️'

  if (
    code >= 71 &&
    code <= 77
  )
    return '❄️'

  if (
    code >= 80 &&
    code <= 82
  )
    return '🌦️'

  if (
    code >= 85 &&
    code <= 86
  )
    return '🌨️'

  if (
    code >= 95
  )
    return '⛈️'

  return '🌤️'

}


function getWeatherDescription(code) {

  if (
    code === 0
  )
    return 'Bezchmurnie'

  if (
    code === 1
  )
    return 'Przeważnie słonecznie'

  if (
    code === 2
  )
    return 'Częściowe zachmurzenie'

  if (
    code === 3
  )
    return 'Pochmurno'

  if (
    code === 45 ||
    code === 48
  )
    return 'Mgła'

  if (
    code >= 51 &&
    code <= 57
  )
    return 'Mżawka'

  if (
    code >= 61 &&
    code <= 67
  )
    return 'Deszcz'

  if (
    code >= 71 &&
    code <= 77
  )
    return 'Śnieg'

  if (
    code >= 80 &&
    code <= 82
  )
    return 'Przelotny deszcz'

  if (
    code >= 85 &&
    code <= 86
  )
    return 'Przelotny śnieg'

  if (
    code >= 95
  )
    return 'Burza'

  return 'Zmiennie'

}


function getDayName(date) {

  const days = [
    'Nd',
    'Pon',
    'Wt',
    'Śr',
    'Czw',
    'Pt',
    'Sob',
  ]


  return days[
    new Date(
      `${date}T12:00:00`
    ).getDay()
  ]

}


function formatWeatherDate(date) {

  const parts =
    date.split('-')


  if (
    parts.length !== 3
  )
    return date


  return (
    `${parts[2]}.` +
    `${parts[1]}.` +
    `${parts[0]}`
  )

}



/* =====================================================
   DASHBOARD CARD
   ===================================================== */

function DashboardCard({
  icon,
  label,
  value,
  completed,
  onClick,
}) {

  return (

    <button
      type="button"
      className="dashboard-card"
      onClick={onClick}
      style={{
        cursor: onClick ? 'pointer' : 'default',
        textAlign: 'left',
        width: '100%',
        border: 'none',
        font: 'inherit',
      }}
    >

      <div
        className={
          completed
            ? 'dashboard-icon completed'
            : 'dashboard-icon'
        }
      >
        {icon}
      </div>


      <div>

        <span>
          {label}
        </span>


        <strong>
          {value}
        </strong>

      </div>

    </button>

  )

}


const JOB_STAGES = [
  'W toku',
  'Odbiór',
  'Zakończone',
]

function normalizeJobStage(job) {
  if (job?.completed) return 'Zakończone'

  const raw = String(job?.status || '').trim().toLowerCase()

  if (raw === 'planowane' || raw === 'planned') return 'W toku'
  if (raw === 'odbiór' || raw === 'odbior' || raw === 'oczekuje na odbiór') return 'Odbiór'
  if (raw === 'faktura' || raw === 'faktura wystawiona' || raw === 'invoice') return 'Zakończone'
  if (raw === 'zakończone' || raw === 'zakonczone' || raw === 'completed') return 'Zakończone'
  return 'W toku'
}

function getJobStageStyle(stage) {
  switch (stage) {
    case 'Odbiór':
      return { background: '#fff5df', color: '#b77908' }
    case 'Zakończone':
      return { background: '#dcf6e7', color: '#159447' }
    default:
      return { background: '#e9f5ff', color: '#087fce' }
  }
}

/* =====================================================
   JOB CARD
   ===================================================== */

function JobCard({
  job,
  clientName,
  invoices = [],
  onClick,
  onToggleTask,
}) {
  const stage = normalizeJobStage(job)
  const stageStyle = getJobStageStyle(stage)
  const tasks = (Array.isArray(job.notes) ? job.notes : []).filter(Boolean)
  const pendingTasks = tasks.filter((task) => !task.done)
  const completedTaskCount = tasks.filter((task) => task.done).length
  const today = getTodayString()
  const taskPriorityOrder = { urgent: 3, high: 2, normal: 1 }

  const sortTasks = (a, b) => {
    if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1
    const priorityA = taskPriorityOrder[String(a.priority || 'normal').toLowerCase()] || 1
    const priorityB = taskPriorityOrder[String(b.priority || 'normal').toLowerCase()] || 1
    if (priorityA !== priorityB) return priorityB - priorityA
    const dateA = a.reminderEnabled && a.date ? a.date : ''
    const dateB = b.reminderEnabled && b.date ? b.date : ''
    const overdueA = !a.done && dateA && dateA < today ? 1 : 0
    const overdueB = !b.done && dateB && dateB < today ? 1 : 0
    if (overdueA !== overdueB) return overdueB - overdueA
    if (dateA !== dateB) {
      if (!dateA) return 1
      if (!dateB) return -1
      return dateA.localeCompare(dateB)
    }
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  }

  const sortedTasks = [...tasks].sort(sortTasks)
  const visibleTasks = sortedTasks.filter((task) => !task.done).slice(0, 3)
  const completedTasks = sortedTasks.filter((task) => task.done)
  const extraCompletedTasks = Math.max(0, completedTasks.length - Math.max(0, 3 - visibleTasks.length))
  const totalValue = calculateTotal(job)
  const progress = Math.max(0, Math.min(100, Number(job.progress) || 0))
  const linkedInvoice = (invoices || []).find((invoice) => invoiceBelongsToJob(invoice, job.id))
  const invoicePaid = Number(linkedInvoice?.paidAmount || 0)
  const invoiceVatSettled = Number(linkedInvoice?.vatSettledAmount || 0)
  const invoiceGross = Number(linkedInvoice?.grossAmount || 0)
  const invoiceSettledTotal = invoicePaid + invoiceVatSettled
  const invoiceRemaining = getInvoiceRemaining(linkedInvoice)
  const invoiceStatusLabel = linkedInvoice
    ? invoiceRemaining <= 0.01
      ? 'Zapłacona'
      : invoiceSettledTotal > 0
        ? 'Częściowo zapłacona'
        : linkedInvoice.status || 'Wystawiona'
    : 'Brak faktury'

  const quantityItems = [
    ['mb', 'MB', Number(job.quantities?.mb || 0)],
    ['m2', 'm²', Number(job.quantities?.m2 || 0)],
    ['kg', 'kg', Number(job.quantities?.kg || 0)],
  ].filter(([, , value]) => value > 0)

  const showPriority = stage !== 'Zakończone' && (job.priority === 'urgent' || job.priority === 'high')

  return (
    <article
      className="job-card job-card-with-tasks"
      onClick={(event) => {
        if (!event.target.closest('button, a, input, select, textarea')) onClick?.()
      }}
    >
      <div className="job-card-main">
        <div className="job-card-topline">
          <div className="job-card-identity">
            {job.mainPhoto?.url ? (
              <img
                className="job-card-photo"
                src={job.mainPhoto.url}
                alt={job.mainPhoto.name || job.name}
                title="Zdjęcie główne"
              />
            ) : (
              <span className="job-card-photo job-card-photo-empty" aria-hidden="true">{capitalizeDisplay(job.name || '?').charAt(0)}</span>
            )}

            <span className="job-card-identity-text">
              <strong>{capitalizeDisplay(job.name)}</strong>
              <span>{capitalizeDisplay(job.location || 'Brak lokalizacji')}</span>
              {clientName && (
                <small className="job-card-client-name">
                  <UserRound size={11} strokeWidth={1.75} aria-hidden="true" /> {capitalizeDisplay(clientName)}
                </small>
              )}
            </span>
          </div>

          <div className="jobs-page-card-badges">
            <span className={stage === 'Zakończone' ? 'status completed' : stage === 'Odbiór' ? 'status receipt' : 'status active'} style={stageStyle}>
              <span className="status-dot" aria-hidden="true" />
              {stage === 'Zakończone' ? 'ZAKOŃCZONA' : stage === 'Odbiór' ? 'ODBIÓR' : 'W TOKU'}
            </span>

            {showPriority && (
              <span className={job.priority === 'urgent' ? 'job-priority-badge urgent' : 'job-priority-badge high'}>
                <span className="priority-dot" aria-hidden="true" />
                {job.priority === 'urgent' ? 'PILNY' : 'WYSOKI'}
              </span>
            )}

            {job.plannedEndDate && (
              <span className={job.plannedEndDate < today ? 'job-deadline overdue' : 'job-deadline'}>
                {job.plannedEndDate < today ? 'po terminie' : formatDeadlineShort(job.plannedEndDate)}
              </span>
            )}
          </div>
        </div>

        <div className={stage === 'Zakończone' ? 'job-card-progress job-card-progress-completed' : 'job-card-progress'}>
          <div className="job-card-progress-label">
            <span>{stage === 'Zakończone' ? 'Postęp' : 'Postęp realizacji'}</span>
            <strong>{formatDisplayNumber(progress, { maximumFractionDigits: 0 })}%</strong>
          </div>
          <div className="progress-bar">
            <div className="progress-fill" style={{ width: progress + '%' }} />
          </div>
        </div>

        <div className="job-card-metrics">
          {quantityItems.map(([key, label, value]) => (
            <div key={key}>
              <span>{label}</span>
              <strong>{formatDisplayNumber(value)}</strong>
            </div>
          ))}
          <div className="job-card-value">
            <span>Wartość</span>
            <strong>{formatMoney(totalValue)} <small>netto</small></strong>
          </div>
        </div>

        {linkedInvoice ? (
          <div className="job-card-invoice-summary">
            <div className="job-card-invoice-row">
              <strong className="job-card-invoice-number">{linkedInvoice.invoiceNumber || 'Faktura'}</strong>
              <strong className="job-card-invoice-gross">{formatMoney(invoiceGross)} <small>brutto</small></strong>
            </div>
            <div className="job-card-invoice-row">
              <span className={invoiceRemaining > 0.01 ? 'invoice-status-unpaid' : 'invoice-status-paid'}>
                {invoiceStatusLabel}
              </span>
              {invoiceStatusLabel === 'Częściowo zapłacona' ? (
                <small className="invoice-remaining">Pozostało: {formatMoney(invoiceRemaining)}</small>
              ) : (
                <span />
              )}
            </div>
          </div>
        ) : (
          <div className="job-card-no-invoice">Brak faktury</div>
        )}
      </div>

      {tasks.length === 0 && stage !== 'Zakończone' ? (
        <button
          type="button"
          className="job-card-add-task-hint"
          onClick={(event) => {
            event.stopPropagation()
            onClick?.()
          }}
        >
          + Dodaj zadanie
        </button>
      ) : tasks.length > 0 && !(stage === 'Zakończone' && pendingTasks.length === 0) ? (
        <section className="job-card-tasks" aria-label="Zadania">
          <div className="job-card-tasks-header">
            <div>
              <span className="job-card-tasks-label">ZADANIA</span>
              <strong>
                {pendingTasks.length > 0
                  ? formatDisplayNumber(pendingTasks.length) + (pendingTasks.length === 1 ? ' zadanie do wykonania' : ' zadań do wykonania')
                  : 'Wszystkie zadania wykonane'}
              </strong>
            </div>
            <span className="job-card-task-count">
              {formatDisplayNumber(completedTaskCount)}/{formatDisplayNumber(tasks.length)}
            </span>
          </div>

          {visibleTasks.map((task) => (
            <div className="job-task-row" key={task.id}>
              <button
                type="button"
                className="job-task-checkbox"
                aria-label="Oznacz jako wykonane"
                onClick={(e) => {
                  e.stopPropagation()
                  onToggleTask?.(job, task.id)
                }}
              />
              <button
                type="button"
                className="job-task-text"
                onClick={(e) => {
                  e.stopPropagation()
                  onClick?.()
                }}
              >
                <strong>{task.text}</strong>
                {(task.assignee || task.priority === 'high' || task.priority === 'urgent') && (
                  <span className="job-task-meta">
                    {task.assignee && <span><UserRound size={10} strokeWidth={1.75} aria-hidden="true" /> {task.assignee}</span>}
                    {task.priority === 'urgent' && <span className="task-priority task-priority-urgent"><span className="priority-dot" />pilne</span>}
                    {task.priority === 'high' && <span className="task-priority task-priority-high"><span className="priority-dot" />wysoki</span>}
                  </span>
                )}
                {task.date && <span>{formatDate(task.date)}</span>}
              </button>
            </div>
          ))}

          {extraCompletedTasks > 0 && (
            <div className="job-card-completed-summary">+ {formatDisplayNumber(extraCompletedTasks)} wykonanych</div>
          )}

          {(tasks.length > visibleTasks.length || pendingTasks.length === 0) && (
            <button type="button" className="job-card-more-tasks" onClick={(e) => { e.stopPropagation(); onClick?.() }}>
              {pendingTasks.length === 0 ? 'Zobacz wszystkie zadania →' : 'Pokaż wszystkie zadania →'}
            </button>
          )}
        </section>
      ) : null}

      <button
        type="button"
        className="job-card-open-link"
        onClick={(event) => {
          event.stopPropagation()
          onClick?.()
        }}
      >
        <span>Otwórz szczegóły realizacji</span>
        <ArrowRight size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </article>
  )
}


/* =====================================================
   REALIZACJE
   ===================================================== */

function JobsPage({
  jobs,
  clients,
  invoices = [],
  onOpenJob,
  onToggleJobTask,
  onAddJob,
  deletedJobs,
  onRestoreJob,
  onPermanentDeleteJob,
}) {
  const [filter, setFilter] = useState('all')
  const [showTrash, setShowTrash] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortMode, setSortMode] = useState('newest')

  useEffect(() => {
    const handleDashboardTab = (event) => {
      const requestedTab = event.detail
      if (['all', 'planned', 'active', 'receipt', 'completed'].includes(requestedTab)) {
        setFilter(requestedTab)
      }
    }

    window.addEventListener('aeroinstal-open-jobs-tab', handleDashboardTab)
    return () => window.removeEventListener('aeroinstal-open-jobs-tab', handleDashboardTab)
  }, [])

  const clientForJob = (job) =>
    (clients || []).find((client) => String(client.id) === String(job.clientId || ''))

  const normalizedQuery = searchQuery.trim().toLocaleLowerCase('pl-PL')

  const filteredJobs = jobs
    .filter((job) => {
      const stage = normalizeJobStage(job)
      if (filter === 'active' && stage !== 'W toku') return false
      if (filter === 'receipt' && stage !== 'Odbiór') return false
      if (filter === 'completed' && stage !== 'Zakończone') return false

      if (!normalizedQuery) return true

      const client = clientForJob(job)
      const haystack = [
        job.name,
        job.location,
        client?.shortName,
        client?.name,
      ].filter(Boolean).join(' ').toLocaleLowerCase('pl-PL')

      return haystack.includes(normalizedQuery)
    })
    .sort((a, b) => {
      if (sortMode === 'deadline') {
        const dateA = a.plannedEndDate || '9999-12-31'
        const dateB = b.plannedEndDate || '9999-12-31'
        return dateA.localeCompare(dateB)
      }

      const dateA = String(a.createdAt || '')
      const dateB = String(b.createdAt || '')
      return dateB.localeCompare(dateA)
    })

  const activeCount = jobs.filter((job) => normalizeJobStage(job) === 'W toku').length
  const receiptCount = jobs.filter((job) => normalizeJobStage(job) === 'Odbiór').length
  const completedCount = jobs.filter((job) => normalizeJobStage(job) === 'Zakończone').length

  const filterItems = [
    ['all', 'Wszystkie', jobs.length],
    ['active', 'W toku', activeCount],
    ['receipt', 'Odbiór', receiptCount],
    ['completed', 'Zakończone', completedCount],
  ]

  return (
    <div className="sub-page jobs-page">
      <div className="jobs-page-header">
        <div>
          <div className="small-label">AEROINSTAL</div>
          <h1>Realizacje</h1>
        </div>

        <div className="jobs-page-header-actions">
          <button
            type="button"
            className="jobs-page-new-button"
            onClick={onAddJob}
          >
            <Plus size={16} strokeWidth={2} />
            Nowa realizacja
          </button>

          <button
            type="button"
            className="jobs-page-trash-button"
            onClick={() => setShowTrash((value) => !value)}
            aria-label={showTrash ? 'Ukryj kosz' : 'Otwórz kosz'}
            title={showTrash ? 'Ukryj kosz' : 'Kosz'}
          >
            <Trash2 size={18} strokeWidth={1.75} />
            {deletedJobs?.length > 0 && <span>{deletedJobs.length}</span>}
          </button>
        </div>
      </div>

      <div className="jobs-page-search-row">
        <div className="jobs-page-search">
          <Search size={18} strokeWidth={1.75} aria-hidden="true" />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Szukaj realizacji lub klienta"
            aria-label="Szukaj realizacji lub klienta"
          />
        </div>

        <button
          type="button"
          className="jobs-page-sort-button"
          onClick={() => setSortMode((value) => value === 'newest' ? 'deadline' : 'newest')}
          title={sortMode === 'newest' ? 'Sortuj po terminie' : 'Sortuj po najnowszych'}
          aria-label={sortMode === 'newest' ? 'Sortuj po terminie' : 'Sortuj po najnowszych'}
        >
          <ArrowUpDown size={18} strokeWidth={1.75} />
        </button>
      </div>

      {showTrash && (
        <div className="jobs-page-trash-panel">
          <div className="jobs-page-trash-header">
            <div>
              <strong>Kosz</strong>
              <span>Realizacje są przechowywane przez 30 dni.</span>
            </div>
            <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
          </div>

          {(!deletedJobs || deletedJobs.length === 0) && (
            <div className="jobs-page-trash-empty">Kosz jest pusty.</div>
          )}

          {(deletedJobs || []).map((job) => (
            <div key={job.id} className="jobs-page-trash-row">
              <div>
                <strong>{capitalizeDisplay(job.name)}</strong>
                <span>{job.location || 'Brak lokalizacji'}</span>
                <small>
                  Usunięto: {job.deletedAt ? new Date(job.deletedAt).toLocaleDateString('pl-PL') : '—'}
                </small>
              </div>
              <div>
                <button type="button" onClick={() => onRestoreJob(job)}>Przywróć</button>
                <button type="button" onClick={() => onPermanentDeleteJob(job)}>Usuń na zawsze</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="jobs-page-filters" role="tablist" aria-label="Filtr realizacji">
        {filterItems.map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            className={filter === value ? 'is-active' : ''}
            onClick={() => setFilter(value)}
            role="tab"
            aria-selected={filter === value}
          >
            <span>{label}</span>
            <small>{count}</small>
          </button>
        ))}
      </div>

      <div className="jobs">
        {filteredJobs.length === 0 ? (
          <div className="jobs-page-empty-filter">
            <span>Brak realizacji pasujących do filtra</span>
            <button
              type="button"
              onClick={() => {
                setFilter('all')
                setSearchQuery('')
              }}
            >
              Wyczyść filtry
            </button>
          </div>
        ) : (
          filteredJobs.map((job) => (
            <JobCard
              key={job.id}
              job={job}
              clientName={clientForJob(job)?.shortName || clientForJob(job)?.name || ''}
              onClick={() => onOpenJob(job)}
              onToggleTask={onToggleJobTask}
              invoices={invoices}
            />
          ))
        )}
      </div>
    </div>
  )
}


/* =====================================================
   NOWA REALIZACJA
   ===================================================== */

function NewJobPage({
  newJob,
  setNewJob,
  settings,
  clients,
  onBack,
  onCreate,
}) {

  useEffect(() => {
    setNewJob((current) => ({
      ...current,
      rates: {
        mb: settings.rates.mb,
        m2: settings.rates.m2,
        kg: settings.rates.kg,
      },
    }))
  }, [])

  const [valueBasis, setValueBasis] = useState('netto')

  const total =

    (parseDecimal(newJob.quantities.mb) || 0) *

      (Number(
        newJob.rates.mb
      ) || 0)

    +

    (parseDecimal(newJob.quantities.m2) || 0) *

      (Number(
        newJob.rates.m2
      ) || 0)

    +

    (parseDecimal(newJob.quantities.kg) || 0) *

      (Number(
        newJob.rates.kg
      ) || 0)


  const change = (
    field,
    value
  ) => {

    setNewJob({

      ...newJob,

      [field]:
        value,

    })

  }


  const changeQuantity = (
    field,
    value
  ) => {

    setNewJob({

      ...newJob,

      quantities: {

        ...newJob.quantities,

        [field]:
          value,

      },

    })

  }


  const changeRate = (
    field,
    value
  ) => {

    setNewJob({

      ...newJob,

      rates: {

        ...newJob.rates,

        [field]:
          value,

      },

    })

  }


  return (

    <div className="jobs-page-form-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onBack()
    }}>
      <div className="jobs-page-form-sheet" onMouseDown={(event) => event.stopPropagation()}>

      <div className="details-top">

        <button

          className="back-button"

          onClick={
            onBack
          }

        >
          ← Wróć
        </button>

      </div>


      <div className="page-heading">

        <div>

          <div className="small-label">AEROINSTAL</div>
          <h1>Nowa realizacja</h1>
          <p className="jobs-page-form-subtitle">Podstawowe dane realizacji</p>

        </div>

      </div>


      <div className="detail-card">

        <h2>
          Podstawowe informacje
        </h2>


        <div className="note-form new-job-basic-form">

          <label>Nazwa realizacji</label>

          <input

            className="job-new-input"

            placeholder="Nazwa realizacji"

            value={
              newJob.name
            }

            onChange={(e) =>
              change(
                'name',
                e.target.value
              )
            }

          />


          <label>Lokalizacja / statek</label>

          <input

            className="job-new-input"

            placeholder="Lokalizacja / statek"

            value={
              newJob.location
            }

            onChange={(e) =>
              change(
                'location',
                e.target.value
              )
            }

          />

          <label>Klient</label>
          <div className="jobs-page-select-wrap">
            <select
              className="job-new-input"
              value={newJob.clientId || ''}
              onChange={(e) => change('clientId', e.target.value || null)}
            >
              <option value="">Klient — opcjonalnie</option>
              {(clients || []).map((client) => (
                <option key={client.id} value={client.id}>{client.shortName || client.name}</option>
              ))}
            </select>
            <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
          </div>

          <label>Priorytet</label>
          <div className="jobs-page-select-wrap">
            <select
              className="job-new-input"
              value={newJob.priority || 'normal'}
              onChange={(e) => change('priority', e.target.value)}
            >
              <option value="normal">Normalny priorytet</option>
              <option value="high">Wysoki priorytet</option>
              <option value="urgent">Pilny priorytet</option>
            </select>
            <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
          </div>

          <label>Termin zakończenia</label>
          <input
            className="job-new-input"
            type="date"
            value={newJob.plannedEndDate || ''}
            onChange={(e) => change('plannedEndDate', e.target.value || null)}
          />
        </div>

      </div>


      <div className="detail-card">

        <h2>
          Zakres realizacje
        </h2>


        <div className="detail-quantities">

          <div className="quantity-box">

            <span>
              MB
            </span>

            <input

              type="text"

              inputMode="decimal"

              value={quantityInputValue(newJob.quantities.mb)} placeholder="0"

              onChange={(e) =>
                changeQuantity(
                  'mb',
                  e.target.value
                )
              }

            />

          </div>


          <div className="quantity-box">

            <span>
              m²
            </span>

            <input

              type="text"

              inputMode="decimal"

              value={quantityInputValue(newJob.quantities.m2)} placeholder="0"

              onChange={(e) =>
                changeQuantity(
                  'm2',
                  e.target.value
                )
              }

            />

          </div>


          <div className="quantity-box">

            <span>
              kg
            </span>

            <input

              type="text"

              inputMode="decimal"

              value={quantityInputValue(newJob.quantities.kg)} placeholder="0"

              onChange={(e) =>
                changeQuantity(
                  'kg',
                  e.target.value
                )
              }

            />

          </div>

        </div>

      </div>


      <div className="detail-card jobs-page-value-card">

        <h2>Wartość</h2>

        <div className="jobs-page-value-toggle">
          <button
            type="button"
            className={valueBasis === 'netto' ? 'is-active' : ''}
            onClick={() => setValueBasis('netto')}
          >
            Netto
          </button>
          <button
            type="button"
            className={valueBasis === 'brutto' ? 'is-active' : ''}
            onClick={() => setValueBasis('brutto')}
          >
            Brutto
          </button>
        </div>

        <div className="jobs-page-total-preview">
          <span>Łączna wartość</span>
          <strong>{formatMoney(valueBasis === 'brutto' ? total * 1.23 : total)} <small>{valueBasis}</small></strong>
        </div>
      </div>

      <div className="detail-card">


        <div className="finance-row new-job-rate-row">

          <div className="new-job-rate-heading">

            <strong>
              MB
            </strong>

            <small>
              {newJob.quantities.mb || 0} MB
            </small>

          </div>


          <div className="new-job-rate-input-wrap">

            <input
              className="rate-input"
              type="text"
              inputMode="decimal"
              value={newJob.rates.mb}
              onChange={(e) =>
                changeRate(
                  'mb',
                  e.target.value
                )
              }
            />

            <span className="new-job-rate-unit">
              zł / MB
            </span>

          </div>


          <div className="new-job-rate-total">
            <span>Wartość</span>
            <strong>
              {formatMoney(
                (parseDecimal(newJob.quantities.mb) || 0) *
                (Number(newJob.rates.mb) || 0)
              )}
            </strong>
          </div>

        </div>


        <div className="finance-row new-job-rate-row">

          <div className="new-job-rate-heading">

            <strong>
              m²
            </strong>

            <small>
              {newJob.quantities.m2 || 0} m²
            </small>

          </div>


          <div className="new-job-rate-input-wrap">

            <input
              className="rate-input"
              type="text"
              inputMode="decimal"
              value={newJob.rates.m2}
              onChange={(e) =>
                changeRate(
                  'm2',
                  e.target.value
                )
              }
            />

            <span className="new-job-rate-unit">
              zł / m²
            </span>

          </div>


          <div className="new-job-rate-total">
            <span>Wartość</span>
            <strong>
              {formatMoney(
                (parseDecimal(newJob.quantities.m2) || 0) *
                (Number(newJob.rates.m2) || 0)
              )}
            </strong>
          </div>

        </div>


        <div className="finance-row new-job-rate-row">

          <div className="new-job-rate-heading">

            <strong>
              kg
            </strong>

            <small>
              {newJob.quantities.kg || 0} kg
            </small>

          </div>


          <div className="new-job-rate-input-wrap">

            <input
              className="rate-input"
              type="text"
              inputMode="decimal"
              value={newJob.rates.kg}
              onChange={(e) =>
                changeRate(
                  'kg',
                  e.target.value
                )
              }
            />

            <span className="new-job-rate-unit">
              zł / kg
            </span>

          </div>


          <div className="new-job-rate-total">
            <span>Wartość</span>
            <strong>
              {formatMoney(
                (parseDecimal(newJob.quantities.kg) || 0) *
                (Number(newJob.rates.kg) || 0)
              )}
            </strong>
          </div>

        </div>


        <div className="job-footer">

          <span>
            Łączna wartość
          </span>

          <strong>
            {formatMoney(
              total
            )}
          </strong>

        </div>

      </div>


      <div className="jobs-page-form-actions">
        <button
          type="button"
          className="jobs-page-form-cancel"
          onClick={onBack}
        >
          Anuluj
        </button>
        <button
          type="button"
          className="jobs-page-form-save"
          onClick={onCreate}
        >
          Zapisz
        </button>
      </div>
    </div>
  </div>

  )

}


/* =====================================================
   SZCZEGÓŁY REALIZACJE
   ===================================================== */

function JobDetails({
  job,
  clients,
  company,
  invoices = [],
  onCreateInvoice,
  onOpenInvoice,
  onBack,
  onUpdate,
  onDelete,
  organizationMembers = [],
}) {

  const [editedJob, setEditedJob] =
    useState(job)

  const [photoPreview, setPhotoPreview] = useState(null)

  useEffect(() => {
    if (!photoPreview) return undefined
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setPhotoPreview(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [photoPreview])

  const [jobTeams, setJobTeams] = useState([])

  useEffect(() => {
    let cancelled = false

    const loadJobTeams = async () => {
      try {
        const [{ data: teamRows, error: teamError }, { data: memberRows, error: memberError }] = await Promise.all([
          supabase.from('teams').select('id,name').order('created_at', { ascending: true }),
          supabase.from('team_members').select('team_id,user_id'),
        ])
        if (teamError) throw teamError
        if (memberError) throw memberError

        const membersByTeam = (memberRows || []).reduce((acc, item) => {
          const key = String(item.team_id)
          acc[key] = [...(acc[key] || []), String(item.user_id)]
          return acc
        }, {})

        if (!cancelled) {
          setJobTeams((teamRows || []).map((team) => ({
            ...team,
            memberIds: membersByTeam[String(team.id)] || [],
          })))
        }
      } catch (error) {
        console.error('Nie udało się wczytać ekip dla roboty:', error)
        if (!cancelled) setJobTeams([])
      }
    }

    loadJobTeams()

    return () => {
      cancelled = true
    }
  }, [])



  const [editing, setEditing] =
    useState(false)


  const materialInputRef =
    useRef(null)


  const assemblyInputRef =
    useRef(null)


  const photoInputRef =
    useRef(null)


  const mainPhotoInputRef =
    useRef(null)


  const [showNoteForm, setShowNoteForm] =
    useState(false)


  const [editingNoteId, setEditingNoteId] =
    useState(null)


  const [editingNoteText, setEditingNoteText] =
    useState('')


  const [newNote, setNewNote] =
    useState({

      text: '',

      assignee: '',

      priority: 'normal',

      reminderEnabled: false,

      date: '',

      time: '',

    })


  useEffect(() => {

    if (!editing) setEditedJob(job)

  }, [job, editing])

  const linkedInvoice = (invoices || []).find(
    (invoice) => invoiceBelongsToJob(invoice, job.id)
  ) || null
  const [jobCosts, setJobCosts] = useState([])
  const [showCostForm, setShowCostForm] = useState(false)
  const [editingCostId, setEditingCostId] = useState(null)
  const jobCostSavingRef = useRef(false)
  const [costForm, setCostForm] = useState({
    costType: 'material',
    description: '',
    quantity: '1',
    unit: 'szt.',
    unitCost: '',
    costDate: getTodayString(),
    employeeId: '',
    employeeName: '',
  })

  useEffect(() => {
    let cancelled = false
    getJobCosts(job.id)
      .then((costs) => {
        if (!cancelled) setJobCosts(costs)
      })
      .catch((error) => console.error('Nie udało się wczytać kosztów realizacji:', error))
    return () => { cancelled = true }
  }, [job.id])

  const totalJobCosts = jobCosts.reduce(
    (sum, cost) => sum + Number(cost.totalCost || 0),
    0
  )
  const manualLaborCosts = jobCosts
    .filter((cost) => cost.costType === 'hours')
    .reduce((sum, cost) => sum + Number(cost.totalCost || 0), 0)

  const [jobTimeEntries, setJobTimeEntries] = useState([])
  const [jobCalendarPlans, setJobCalendarPlans] = useState([])
  const [selectedTimeEmployeeId, setSelectedTimeEmployeeId] = useState('team')
  const [manualTimeInputs, setManualTimeInputs] = useState({
    transport: { hours: '', minutes: '' },
    warehouse: { hours: '', minutes: '' },
    assembly: { hours: '', minutes: '' },
  })
  const [manualTimeSaving, setManualTimeSaving] = useState(false)
  const [editingManualTime, setEditingManualTime] = useState(null)
  const [manualTimeUpdating, setManualTimeUpdating] = useState(false)
  const [timeTick, setTimeTick] = useState(Date.now())
  const [jobProfitShares, setJobProfitShares] = useState([])
  const [profitShareSaving, setProfitShareSaving] = useState(false)
  const profitShareSavingRef = useRef(false)
  const [expandedEmployeeHistoryId, setExpandedEmployeeHistoryId] = useState(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      getJobTimeEntries(job.id),
      getJobCalendarPlans(job.id),
      getJobProfitShares(job.id),
    ])
      .then(([entries, calendarPlans, shares]) => {
        if (cancelled) return
        setJobTimeEntries(Array.isArray(entries) ? entries : [])
        setJobCalendarPlans(Array.isArray(calendarPlans) ? calendarPlans : [])
        setJobProfitShares(Array.isArray(shares) ? shares : [])
      })
      .catch((error) => console.error('Nie udało się wczytać czasu, godzin z terminarza lub podziału zysku:', error))
    return () => { cancelled = true }
  }, [job.id])

  useEffect(() => {
    const hasActive = jobTimeEntries.some((entry) => !entry.endedAt)
    if (!hasActive) return undefined
    const timer = window.setInterval(() => setTimeTick(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [jobTimeEntries])

  const getTimeLabel = (timeType) => ({
    transport: 'Transport',
    warehouse: 'Magazyn',
    assembly: 'Montaż',
  }[timeType] || timeType)

  const getEntryMinutes = (entry) => {
    if (!entry?.startedAt) return 0
    if (entry.endedAt) return Math.max(0, Number(entry.durationMinutes || 0))
    return Math.max(0, (timeTick - new Date(entry.startedAt).getTime()) / 60000)
  }

  const formatDuration = (minutes) => {
    const totalMinutes = Math.max(0, Math.round(Number(minutes || 0)))
    const hours = Math.floor(totalMinutes / 60)
    const mins = totalMinutes % 60
    if (hours === 0) return String(mins) + ' min'
    return String(hours) + ' h ' + String(mins).padStart(2, '0') + ' min'
  }

  const totalTrackedMinutes = jobTimeEntries.reduce(
    (sum, entry) => sum + getEntryMinutes(entry),
    0
  )
  const timeByType = ['transport', 'warehouse', 'assembly'].reduce((acc, type) => {
    acc[type] = jobTimeEntries
      .filter((entry) => entry.timeType === type)
      .reduce((sum, entry) => sum + getEntryMinutes(entry), 0)
    return acc
  }, {})
  const assignedTeamMembers = (editedJob.assignedEmployeeIds || [])
    .map((id) => (organizationMembers || []).find(
      (member) => String(member.user_id) === String(id)
    ))
    .filter(Boolean)

  const calendarLaborCost = jobCalendarPlans.reduce((sum, plan) => {
    const hours = Math.max(0, Number(plan.hours_worked || 0))
    if (!hours) return sum

    if (plan.user_id) {
      const member = (organizationMembers || []).find(
        (item) => String(item.user_id) === String(plan.user_id)
      )
      return sum + hours * Number(member?.hourly_rate || 0)
    }

    return sum + hours * assignedTeamMembers.reduce(
      (teamSum, member) => teamSum + Number(member.hourly_rate || 0),
      0
    )
  }, 0)

  const teamElapsedMinutes = totalTrackedMinutes
  // Zachowujemy dotychczasowe zachowanie 2-osobowej ekipy,
  // dopóki konkretna ekipa nie zostanie przypisana do realizacji.
  const teamSize = assignedTeamMembers.length || 2
  const teamLaborMinutes = teamElapsedMinutes * teamSize
  const calendarLaborMinutes = jobCalendarPlans.reduce((sum, plan) => {
    const minutes = Math.max(0, Number(plan.hours_worked || 0)) * 60
    if (!minutes) return sum
    return sum + minutes * (plan.user_id ? 1 : teamSize)
  }, 0)

  const assignedEmployeeLabor = assignedTeamMembers.map((member) => {
    const hours = teamElapsedMinutes / 60
    const hourlyRate = Number(member.hourly_rate || 0)
    const employeeEntries = jobTimeEntries.filter(
      (entry) => String(entry.employeeId || '') === String(member.user_id)
    )
    const directMinutes = employeeEntries.reduce(
      (sum, entry) => sum + getEntryMinutes(entry),
      0
    )
    return {
      ...member,
      hours,
      hourlyRate,
      laborCost: hours * hourlyRate,
      directMinutes,
      directLaborCost: (directMinutes / 60) * hourlyRate,
    }
  })

  const automaticLaborCost = assignedEmployeeLabor.reduce(
    (sum, member) => sum + member.laborCost,
    0
  )

  const effectiveLaborCost = manualLaborCosts > 0
    ? manualLaborCosts
    : calendarLaborCost > 0
      ? calendarLaborCost
      : automaticLaborCost

  const effectiveJobCosts = totalJobCosts - manualLaborCosts + effectiveLaborCost
  const jobRevenue = calculateTotal(editedJob)
  const jobProfit = jobRevenue - effectiveJobCosts
  const jobMargin = jobRevenue > 0 ? (jobProfit / jobRevenue) * 100 : 0
  const laborShareOfRevenue = jobRevenue > 0 ? (effectiveLaborCost / jobRevenue) * 100 : 0
  const effectiveLaborMinutes = calendarLaborMinutes > 0 ? calendarLaborMinutes : teamLaborMinutes
  const profitPerLaborHour = effectiveLaborMinutes > 0 ? jobProfit / (effectiveLaborMinutes / 60) : 0
  const materialOtherCost = totalJobCosts - manualLaborCosts
  const profitabilityStatus = jobRevenue <= 0
    ? 'Brak przychodu'
    : jobProfit < 0
      ? 'Strata'
      : jobMargin < 15
        ? 'Niska marża'
        : jobMargin < 30
          ? 'Dobra marża'
          : 'Bardzo dobra marża'

  const profitabilityAlerts = []
  if (jobRevenue > 0 && jobProfit < 0) {
    profitabilityAlerts.push({
      level: 'danger',
      title: 'Robota przynosi stratę',
      message: 'Koszty realizacji są wyższe od przychodu. Warto sprawdzić materiały, robociznę i zakres prac.',
    })
  } else if (jobRevenue > 0 && jobMargin < 15) {
    profitabilityAlerts.push({
      level: 'warning',
      title: 'Niska marża',
      message: 'Marża tej realizacji spadła poniżej 15%. Sprawdź, czy kolejne koszty nie obniżą wyniku jeszcze bardziej.',
    })
  }

  if (jobRevenue > 0 && laborShareOfRevenue > 50) {
    profitabilityAlerts.push({
      level: 'warning',
      title: 'Wysoki koszt robocizny',
      message: 'Robocizna przekracza 50% przychodu tej realizacji.',
    })
  }

  const activeTimerFor = (employeeId, timeType) =>
    jobTimeEntries.find(
      (entry) =>
        !entry.endedAt &&
        (employeeId === 'team'
          ? !entry.employeeId
          : String(entry.employeeId) === String(employeeId)) &&
        entry.timeType === timeType
    ) || null

  const startTimer = async (timeType) => {
    if (selectedTimeEmployeeId !== 'team') return
    if (activeTimerFor(selectedTimeEmployeeId, timeType)) return
    try {
      const saved = await startJobTimer({
        jobId: editedJob.id,
        employeeId: null,
        employeeName: 'Ekipa',
        timeType,
      })
      setJobTimeEntries((current) => [saved, ...current])
      setTimeTick(Date.now())
    } catch (error) {
      console.error('Nie udało się uruchomić pomiaru czasu:', error)
      showCustomAlert('Nie udało się uruchomić pomiaru czasu. Spróbuj ponownie.')
    }
  }

  const saveManualTime = async (timeType) => {
    if (manualTimeSaving) return
    const input = manualTimeInputs[timeType] || {}
    const hours = String(input.hours ?? '').trim()
    const minutes = String(input.minutes ?? '').trim()
    if (!hours && !minutes) return showCustomAlert('Wpisz liczbę godzin lub minut.')
    if ((hours && (!/^\d+$/.test(hours) || Number(hours) > 24)) ||
        (minutes && (!/^\d+$/.test(minutes) || Number(minutes) > 59))) {
      return showCustomAlert('Godziny muszą być liczbą całkowitą (0–24), a minuty (0–59).')
    }
    const totalMinutes = Number(hours || 0) * 60 + Number(minutes || 0)
    if (totalMinutes <= 0 || totalMinutes > 1440) return showCustomAlert('Wpisz czas od 1 minuty do 24 godzin.')
    setManualTimeSaving(true)
    try {
      const saved = await createManualJobTimeEntry({ jobId: editedJob.id, timeType, durationMinutes: totalMinutes })
      setJobTimeEntries((current) => [saved, ...current])
      setManualTimeInputs((current) => ({ ...current, [timeType]: { hours: '', minutes: '' } }))
      showCustomAlert('Ręczny czas został zapisany.')
    } catch (error) {
      console.error('Nie udało się zapisać ręcznego czasu:', error)
      showCustomAlert('Nie udało się zapisać ręcznego czasu. ' + (error?.message || 'Spróbuj ponownie.'))
    } finally {
      setManualTimeSaving(false)
    }
  }

  const beginEditManualTime = (entry) => {
    const totalMinutes = Math.round(Number(entry.durationMinutes || 0))
    setEditingManualTime({
      id: entry.id,
      hours: String(Math.floor(totalMinutes / 60)),
      minutes: String(totalMinutes % 60),
    })
  }

  const saveEditedManualTime = async () => {
    if (!editingManualTime?.id || manualTimeUpdating) return
    const hours = String(editingManualTime.hours ?? '').trim()
    const minutes = String(editingManualTime.minutes ?? '').trim()
    if ((hours && (!/^\d+$/.test(hours) || Number(hours) > 24)) ||
        (minutes && (!/^\d+$/.test(minutes) || Number(minutes) > 59))) {
      return showCustomAlert('Godziny muszą być liczbą całkowitą (0–24), a minuty (0–59).')
    }
    const totalMinutes = Number(hours || 0) * 60 + Number(minutes || 0)
    if (totalMinutes <= 0 || totalMinutes > 1440) return showCustomAlert('Wpisz czas od 1 minuty do 24 godzin.')
    setManualTimeUpdating(true)
    try {
      const saved = await updateManualJobTimeEntry({ id: editingManualTime.id, durationMinutes: totalMinutes })
      setJobTimeEntries((current) => current.map((entry) => String(entry.id) === String(saved.id) ? saved : entry))
      setEditingManualTime(null)
      await showCustomAlert('Czas został zaktualizowany.')
    } catch (error) {
      console.error('Nie udało się zmienić ręcznego czasu:', error)
      showCustomAlert('Nie udało się zmienić czasu. ' + (error?.message || 'Spróbuj ponownie.'))
    } finally {
      setManualTimeUpdating(false)
    }
  }

  const stopTimer = async (entry) => {
    try {
      const saved = await stopJobTimer(entry)
      setJobTimeEntries((current) =>
        current.map((item) => String(item.id) === String(saved.id) ? saved : item)
      )
    } catch (error) {
      console.error('Nie udało się zatrzymać pomiaru czasu:', error)
      showCustomAlert('Nie udało się zatrzymać pomiaru czasu. Spróbuj ponownie.')
    }
  }

  const removeTimeEntry = async (entry) => {
    if (!entry?.id) return

    const confirmed = await showCustomConfirm(entry?.endedAt
      ? 'Usunąć ten wpis czasu?'
      : 'Zatrzymać i usunąć aktywny pomiar?')
    if (!confirmed) return

    try {
      // „Usuń” zawsze usuwa cały wpis — także aktywny.
      // Nie zatrzymujemy go wcześniej, ponieważ zatrzymanie mogłoby
      // zablokować usunięcie wpisu.
      await deleteJobTimeEntry(entry.id)

      // Usuwamy wpis z UI dopiero po potwierdzeniu z bazy.
      // Nie wykonujemy tutaj ponownego pobrania historii — dzięki temu
      // usunięty wpis nie może zostać przywrócony przez opóźniony odczyt.
      setJobTimeEntries((current) =>
        current.filter((item) => String(item.id) !== String(entry.id))
      )
      setTimeTick(Date.now())

      await showCustomAlert('Wpis czasu został usunięty.')
    } catch (error) {
      console.error('Nie udało się usunąć wpisu czasu:', error)
      showCustomAlert(
        'Nie udało się usunąć wpisu czasu. ' +
        (error?.message || 'Sprawdź połączenie z bazą.')
      )
    }
  }

  const initializeProfitShares = () => {
    if (jobProfitShares.length > 0) return jobProfitShares
    return [
      {
        employeeId: 'profit:lukasz',
        employeeName: 'Łukasz',
        percentage: 50,
      },
      {
        employeeId: 'profit:pawel',
        employeeName: 'Paweł',
        percentage: 50,
      },
    ]
  }

  const currentProfitShares = jobProfitShares.length > 0
    ? jobProfitShares
    : initializeProfitShares()

  const profitShareTotal = currentProfitShares.reduce(
    (sum, share) => sum + Number(share.percentage || 0),
    0
  )

  const saveProfitShares = async () => {
    if (profitShareSavingRef.current) return
    if (currentProfitShares.length === 0) {
      showCustomAlert('Dodaj co najmniej jedną osobę do podziału zysku.')
      return
    }
    if (Math.abs(profitShareTotal - 100) > 0.01) {
      showCustomAlert('Udziały muszą razem dawać dokładnie 100%.')
      return
    }
    profitShareSavingRef.current = true
    setProfitShareSaving(true)
    try {
      const saved = await saveJobProfitShares(editedJob.id, currentProfitShares)
      setJobProfitShares(saved)
    } catch (error) {
      console.error('Nie udało się zapisać podziału zysku:', error)
      showCustomAlert('Nie udało się zapisać podziału zysku. Spróbuj ponownie.')
    } finally {
      profitShareSavingRef.current = false
      setProfitShareSaving(false)
    }
  }

  const individualProfitHours = currentProfitShares.map((share) => {
    const percentage = Number(share.percentage || 0)
    const hours = (effectiveLaborMinutes / 60) * (percentage / 100)
    const profit = jobProfit * (percentage / 100)
    const assignedMember = assignedEmployeeLabor.find(
      (member) =>
        String(member.user_id) === String(share.employeeId) ||
        String(member.display_name || '').trim().toLowerCase() === String(share.employeeName || '').trim().toLowerCase()
    )
    const laborCost = assignedMember?.laborCost || 0
    return { ...share, hours, profit, laborCost, hourly: hours > 0 ? profit / hours : 0 }
  })

  const resetCostForm = () => {
    setCostForm({
      costType: 'material',
      description: '',
      quantity: '1',
      unit: 'szt.',
      unitCost: '',
      costDate: getTodayString(),
      employeeId: '',
      employeeName: '',
    })
    setEditingCostId(null)
    setShowCostForm(false)
  }

  const saveJobCost = async () => {
    if (jobCostSavingRef.current) return
    const description = String(costForm.description || '').trim()
    const quantity = parseDecimal(costForm.quantity)
    const unitCost = parseDecimal(costForm.unitCost)

    if (!description) {
      showCustomAlert('Podaj nazwę kosztu.')
      return
    }
    if (quantity <= 0 || unitCost < 0) {
      showCustomAlert('Podaj prawidłową ilość i koszt jednostkowy.')
      return
    }

    if (costForm.costType === 'hours' && !costForm.employeeId) {
      showCustomAlert('Wybierz pracownika dla kosztu robocizny.')
      return
    }

    jobCostSavingRef.current = true
    try {
      const payload = {
        id: editingCostId || undefined,
        jobId: editedJob.id,
        costType: costForm.costType,
        description,
        quantity,
        unit: costForm.unit || 'szt.',
        unitCost,
        costDate: costForm.costDate || null,
        employeeId: costForm.costType === 'hours' ? (costForm.employeeId || null) : null,
        employeeName: costForm.costType === 'hours' ? (costForm.employeeName || '') : '',
      }

      const saved = editingCostId
        ? await updateJobCost(payload)
        : await createJobCost(payload)

      setJobCosts((current) =>
        editingCostId
          ? current.map((item) => String(item.id) === String(saved.id) ? saved : item)
          : [saved, ...current]
      )
      resetCostForm()
    } catch (error) {
      console.error('Nie udało się zapisać kosztu realizacji:', error)
      showCustomAlert('Nie udało się zapisać kosztu. Spróbuj ponownie.')
    } finally {
      jobCostSavingRef.current = false
    }
  }

  const startEditJobCost = (cost) => {
    setEditingCostId(cost.id)
    setCostForm({
      costType: cost.costType || 'other',
      description: cost.description || '',
      quantity: String(cost.quantity ?? 1),
      unit: cost.unit || 'szt.',
      unitCost: String(cost.unitCost ?? 0),
      costDate: cost.costDate || '',
      employeeId: cost.employeeId || '',
      employeeName: cost.employeeName || '',
    })
    setShowCostForm(true)
  }

  const removeJobCost = async (cost) => {
    const confirmed = await showCustomConfirm('Usunąć ten koszt z realizacji?')
    if (!confirmed) return

    try {
      await deleteJobCost(cost.id)
      setJobCosts((current) => current.filter((item) => String(item.id) !== String(cost.id)))
    } catch (error) {
      console.error('Nie udało się usunąć kosztu realizacji:', error)
      showCustomAlert('Nie udało się usunąć kosztu. Spróbuj ponownie.')
    }
  }

  const saveChanges = async () => {
    if (!editedJob.name.trim()) {

      showCustomAlert(
        'Podaj nazwę realizacje.'
      )

      return

    }


    const updatedJob = {

      ...editedJob,

      name:
        capitalizeWordsForSave(editedJob.name),

      location:
        capitalizeWordsForSave(editedJob.location) ||
        'Brak lokalizacji',

      progress:
        Math.min(
          100,
          Math.max(
            0,
            Number(
              editedJob.progress
            ) || 0
          )
        ),

      quantities: {

        mb:
          parseDecimal(
            editedJob.quantities.mb
          ) || 0,

        m2:
          parseDecimal(
            editedJob.quantities.m2
          ) || 0,

        kg:
          parseDecimal(
            editedJob.quantities.kg
          ) || 0,

      },

      rates: {

        mb:
          parseDecimal(
            editedJob.rates.mb
          ) || 0,

        m2:
          parseDecimal(
            editedJob.rates.m2
          ) || 0,

        kg:
          parseDecimal(
            editedJob.rates.kg
          ) || 0,

      },

      status:
        normalizeJobStage(editedJob),

      completed:
        normalizeJobStage(editedJob) === 'Zakończone',

      completedAt:
        normalizeJobStage(editedJob) === 'Zakończone'
          ? (editedJob.completedAt || getTodayString())
          : null,

    }


    // Nie zamykaj formularza, dopóki Supabase nie potwierdzi zapisu.
    const saved = await onUpdate(updatedJob)

    if (saved === false) {
      return
    }

    setEditedJob(updatedJob)

    setEditing(false)

  }


  const changeStage = async (nextStage) => {
    const today = getTodayString()
    const isCompleted = nextStage === 'Zakończone'
    const progress = isCompleted
      ? 100
      : nextStage === 'Odbiór'
        ? 95
        : Math.min(90, Math.max(0, Number(editedJob.progress || 0)))

    const updatedJob = {
      ...editedJob,
      status: nextStage,
      completed: isCompleted,
      completedAt: isCompleted ? (editedJob.completedAt || today) : null,
      progress,
    }

    onUpdate(updatedJob)
    setEditedJob(updatedJob)
  }

  const nextStage = normalizeJobStage(editedJob) === 'W toku'
      ? 'Odbiór'
      : normalizeJobStage(editedJob) === 'Odbiór'
        ? 'Zakończone'
        : null

  const updateProgressBy = (delta) => {
    const current = Math.max(0, Math.min(100, Number(editedJob.progress) || 0))
    const progress = Math.max(0, Math.min(100, current + delta))
    const stage = progress >= 100 ? 'Zakończone' : progress >= 95 ? 'Odbiór' : 'W toku'
    const isCompleted = stage === 'Zakończone'
    const updatedJob = {
      ...editedJob,
      progress,
      status: stage,
      completed: isCompleted,
      completedAt: isCompleted ? (editedJob.completedAt || getTodayString()) : null,
    }
    setEditedJob(updatedJob)
    onUpdate(updatedJob)
  }

  const updateQuantity = (
    field,
    value
  ) => {

    setEditedJob({

      ...editedJob,

      quantities: {

        ...editedJob.quantities,

        [field]:
          value,

      },

    })

  }


  const updateRate = (
    field,
    value
  ) => {

    setEditedJob({

      ...editedJob,

      rates: {

        ...editedJob.rates,

        [field]:
          value,

      },

    })

  }


  const addDocument = async (
    type,
    file
  ) => {

    if (!file)
      return

    try {

      const oldDocument =
        editedJob.documents?.[type] || null

      const uploadedDocument =
        await uploadSupabaseFile(
          editedJob.id,
          `documents/${type}`,
          file
        )

      const document = {
        name: file.name,
        type: file.type,
        size: file.size,
        url: uploadedDocument.url,
        path: uploadedDocument.path,
      }

      const updatedJob = {
        ...editedJob,

        documents: {
          ...editedJob.documents,

          [type]:
            document,

        },

      }

      setEditedJob(updatedJob)

      const saved = await onUpdate(updatedJob)

      if (saved === false) {
        // Zachowaj stary dokument, jeśli zapis nowych metadanych się nie udał.
        setEditedJob(editedJob)
        onUpdate(editedJob, { skipSupabase: true })

        try {
          await deleteSupabaseFile(uploadedDocument.path)
        } catch (cleanupError) {
          console.error(
            'Nie udało się posprzątać nowego dokumentu po błędzie zapisu:',
            cleanupError
          )
        }

        return
      }

      // Stary plik usuwamy dopiero po potwierdzonym zapisie nowych metadanych.
      if (oldDocument?.path) {
        try {
          await deleteSupabaseFile(oldDocument.path)
        } catch (error) {
          console.error(
            'Nie udało się usunąć poprzedniego dokumentu ze Storage:',
            error
          )
        }
      }

    } catch (error) {

      console.error(
        'Nie udało się wysłać dokumentu do Supabase Storage:',
        error
      )

      showCustomAlert(
        'Nie udało się wysłać dokumentu do Supabase. Spróbuj ponownie.'
      )

    }

  }


  const removeDocument = async (
    type
  ) => {

    const document =
      editedJob.documents?.[type]

    if (!document)
      return

    try {

      const updatedJob = {

        ...editedJob,

        documents: {

          ...editedJob.documents,

          [type]:
            null,

        },

      }

      setEditedJob(updatedJob)

      const saved = await onUpdate(updatedJob)

      if (saved === false) {
        // Nie usuwaj pliku, gdy nie udało się zapisać usunięcia metadanych.
        setEditedJob(editedJob)
        onUpdate(editedJob, { skipSupabase: true })
        return
      }

      if (document.path) {
        try {
          await deleteSupabaseFile(document.path)
        } catch (error) {
          console.error(
            'Nie udało się usunąć dokumentu ze Storage po zapisie metadanych:',
            error
          )
        }
      }

    } catch (error) {

      console.error(
        'Nie udało się usunąć dokumentu ze Storage:',
        error
      )

      showCustomAlert(
        'Nie udało się usunąć dokumentu. Spróbuj ponownie.'
      )

    }

  }


  const renameDocument = async (
    type
  ) => {

    const document =
      editedJob.documents?.[type]

    if (!document)
      return

    const newName =
      await showCustomPrompt(
        'Nowa nazwa pliku:',
        document.name
      )

    if (
      !newName ||
      !newName.trim()
    )
      return

    const updatedJob = {

      ...editedJob,

      documents: {

        ...editedJob.documents,

        [type]: {

          ...document,

          name:
            newName.trim(),

        },

      },

    }

    setEditedJob(
      updatedJob
    )

    onUpdate(
      updatedJob
    )

  }


  const addMainPhoto = async (
    file
  ) => {

    if (!file)
      return

    try {

      const oldMainPhoto =
        editedJob.mainPhoto || null

      const uploadedPhoto =
        await uploadSupabaseFile(
          editedJob.id,
          'main',
          file
        )

      const mainPhoto = {

        name:
          file.name,

        type:
          file.type,

        size:
          file.size,

        url:
          uploadedPhoto.url,

        path:
          uploadedPhoto.path,

      }

      const updatedJob = {

        ...editedJob,

        mainPhoto,

      }

      setEditedJob(updatedJob)

      const saved = await onUpdate(updatedJob)

      if (saved === false) {
        // Baza nadal wskazuje poprzednie zdjęcie — zachowaj je i wycofaj nowy upload.
        setEditedJob(editedJob)
        onUpdate(editedJob, { skipSupabase: true })

        try {
          await deleteSupabaseFile(uploadedPhoto.path)
        } catch (cleanupError) {
          console.error(
            'Nie udało się posprzątać nowego zdjęcia głównego po błędzie zapisu:',
            cleanupError
          )
        }

        return
      }

      // Usuwaj poprzedni plik dopiero po potwierdzonym zapisie nowych metadanych.
      if (oldMainPhoto?.path) {
        try {
          await deleteSupabaseFile(oldMainPhoto.path)
        } catch (error) {
          console.error(
            'Nie udało się usunąć poprzedniego zdjęcia głównego ze Storage:',
            error
          )
        }
      }

    } catch (error) {

      console.error(
        'Nie udało się wysłać zdjęcia głównego do Supabase Storage:',
        error
      )

      showCustomAlert(
        'Nie udało się wysłać zdjęcia głównego do Supabase. Spróbuj ponownie.'
      )

    }

  }


  const handleMainPhotoPaste = async (event) => {
    const items = Array.from(event.clipboardData?.items || [])

    const imageItem = items.find(
      (item) =>
        item.type &&
        item.type.startsWith('image/')
    )

    if (!imageItem) {
      return
    }

    const file = imageItem.getAsFile()

    if (!file) {
      return
    }

    event.preventDefault()

    await addMainPhoto(file)
  }


  const removeMainPhoto = async () => {

    const mainPhoto =
      editedJob.mainPhoto

    if (!mainPhoto)
      return

    try {

      const updatedJob = {

        ...editedJob,

        mainPhoto: null,

      }

      setEditedJob(updatedJob)

      const saved = await onUpdate(updatedJob)

      if (saved === false) {
        // Nie usuwaj pliku, jeśli nie udało się zapisać zmiany w bazie.
        setEditedJob(editedJob)
        onUpdate(editedJob, { skipSupabase: true })
        return
      }

      if (mainPhoto.path) {
        try {
          await deleteSupabaseFile(mainPhoto.path)
        } catch (error) {
          // Metadane zostały usunięte; ewentualny plik-sierota nie blokuje UI.
          console.error(
            'Nie udało się usunąć zdjęcia głównego ze Storage po zapisie metadanych:',
            error
          )
        }
      }

    } catch (error) {

      console.error(
        'Nie udało się usunąć zdjęcia głównego ze Storage:',
        error
      )

      showCustomAlert(
        'Nie udało się usunąć zdjęcia głównego. Spróbuj ponownie.'
      )

    }

  }


  const addPhoto = async (
    file
  ) => {

    if (!file)
      return

    let uploadedPhoto = null

    try {

      uploadedPhoto =
        await uploadSupabaseFile(
          editedJob.id,
          'photos',
          file
        )

      const photo = {

        id:
          typeof crypto !== 'undefined' &&
          crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random()}`,

        name:
          file.name,

        type:
          file.type,

        size:
          file.size,

        url:
          uploadedPhoto.url,

        path:
          uploadedPhoto.path,

      }

      /*
       * Zdjęcie jest dopisywane atomowo
       * przez funkcję Supabase.
       *
       * Nie zapisujemy tutaj całego editedJob,
       * dzięki czemu dwóch użytkowników nie może
       * nadpisać sobie wzajemnie zdjęć.
       */

      const savedJob =
        await appendSupabaseJobPhoto(
          editedJob.id,
          photo
        )

      /*
       * Supabase zwraca pełną, aktualną wersję
       * realizacje wraz ze wszystkimi zdjęciami.
       */

      setEditedJob(
        savedJob
      )

      /*
       * Aktualizujemy tylko stan aplikacji.
       * Nie wysyłamy ponownie całej realizacje do Supabase.
       */

      onUpdate(
        savedJob,
        {
          skipSupabase: true,
        }
      )

    } catch (error) {

      if (uploadedPhoto?.path) {
        try {
          // Jeśli zapis metadanych zdjęcia nie powiódł się, usuń świeżo wgrany obiekt.
          await deleteSupabaseFile(uploadedPhoto.path)
        } catch (cleanupError) {
          console.error(
            'Nie udało się posprzątać zdjęcia po błędzie zapisu metadanych:',
            cleanupError
          )
        }
      }

      console.error(
        'Nie udało się wysłać zdjęcia do Supabase Storage:',
        error
      )

      showCustomAlert(
        'Nie udało się wysłać zdjęcia do Supabase. Spróbuj ponownie.'
      )

    }

  }


  const renamePhoto = async (
    photoId
  ) => {

    const photo =
      (editedJob.photos || [])
        .find(
          (item) =>
            String(item.id) === String(photoId)
        )

    if (!photo)
      return

    const newName =
      await showCustomPrompt(
        'Nowa nazwa pliku:',
        photo.name
      )

    if (
      !newName ||
      !newName.trim()
    )
      return

    try {
      const savedJob = await renameSupabaseJobPhoto(
        editedJob.id,
        photoId,
        newName.trim()
      )
      setEditedJob(savedJob)
      onUpdate(savedJob, { skipSupabase: true })
    } catch (error) {
      console.error('Nie udało się zmienić nazwy zdjęcia:', error)
      await showCustomAlert(error?.message || 'Nie udało się zmienić nazwy zdjęcia.')
    }

  }


  const removePhoto = async (
    photoId
  ) => {

    const photo =
      (editedJob.photos || [])
        .find(
          (item) =>
            String(item.id) === String(photoId)
        )

    if (!photo)
      return

    try {
      // Remove the photo from the shared job record first. If this fails,
      // keep the Storage object so another user's metadata cannot point
      // at a deleted file.
      const savedJob = await removeSupabaseJobPhoto(editedJob.id, photoId)
      setEditedJob(savedJob)
      onUpdate(savedJob, { skipSupabase: true })

      if (photo.path) {
        try {
          await deleteSupabaseFile(photo.path)
        } catch (storageError) {
          // The metadata is already removed safely. Keep the orphaned file
          // rather than reverting the shared record or risking data loss.
          console.error('Zdjęcie usunięto z realizacji, ale nie udało się usunąć pliku ze Storage:', storageError)
          await showCustomAlert('Zdjęcie usunięto z realizacji. Nie udało się jednak usunąć pliku ze schowka; można go posprzątać później.')
        }
      }

    } catch (error) {

      console.error(
        'Nie udało się usunąć zdjęcia ze Storage:',
        error
      )

      showCustomAlert(
        'Nie udało się usunąć zdjęcia. Spróbuj ponownie.'
      )

    }

  }


  const addNote = () => {

    setNewNote({

      text: '',

      assignee: '',

      priority: 'normal',

      reminderEnabled: false,

      date: '',

      time: '',

    })

    setShowNoteForm(
      true
    )

  }


  const saveNote = async () => {

    if (!newNote.text.trim()) {
      return
    }

    const note = {
      id:
        typeof crypto !== 'undefined' &&
        crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`,

      text:
        newNote.text.trim(),

      assignee:
        newNote.assignee || '',

      priority:
        newNote.priority || 'normal',

      done:
        false,

      createdAt:
        new Date().toISOString(),

      reminderEnabled:
        Boolean(newNote.reminderEnabled),

      date:
        newNote.reminderEnabled
          ? (newNote.date || getTodayString())
          : '',

      time:
        newNote.reminderEnabled
          ? (newNote.time || '')
          : '',
    }

    try {
      const savedJob =
        await appendSupabaseJobNote(
          editedJob.id,
          note
        )

      setEditedJob(savedJob)

      onUpdate(savedJob, {
        skipSupabase: true,
      })

      setShowNoteForm(false)

      setNewNote({
        text: '',
        assignee: '',
        priority: 'normal',
        reminderEnabled: false,
        date: '',
        time: '',
      })
    } catch (error) {
      console.error(
        'Nie udało się zapisać notatki w Supabase:',
        error
      )

      showCustomAlert(
        'Nie udało się zapisać notatki. Spróbuj ponownie.'
      )
    }
  }


  const startEditNote = (
    note
  ) => {

    setEditingNoteId(
      note.id
    )

    setEditingNoteText(
      note.text || ''
    )

  }


  const cancelEditNote = () => {

    setEditingNoteId(
      null
    )

    setEditingNoteText(
      ''
    )

  }


  const saveEditedNote = async (
    noteId
  ) => {

    if (!editingNoteText.trim()) {
      return
    }

    try {
      const savedJob =
        await updateSupabaseJobNote(
          editedJob.id,
          noteId,
          {
            text: editingNoteText.trim(),
          }
        )

      setEditedJob(savedJob)

      onUpdate(savedJob, {
        skipSupabase: true,
      })

      cancelEditNote()
    } catch (error) {
      console.error(
        'Nie udało się zmienić notatki w Supabase:',
        error
      )

      showCustomAlert(
        'Nie udało się zmienić notatki. Spróbuj ponownie.'
      )
    }
  }

  const toggleNoteReminder = async (
    noteId
  ) => {

    const note =
      (editedJob.notes || []).find(
        (item) =>
          String(item.id) === String(noteId)
      )

    if (!note) {
      return
    }

    const enabled =
      !Boolean(note.reminderEnabled)

    const patch = {
      reminderEnabled: enabled,
      date: enabled
        ? (note.date || getTodayString())
        : '',
      time: enabled
        ? (note.time || '')
        : '',
    }

    try {
      const savedJob =
        await updateSupabaseJobNote(
          editedJob.id,
          noteId,
          patch
        )

      setEditedJob(savedJob)

      onUpdate(savedJob, {
        skipSupabase: true,
      })
    } catch (error) {
      console.error(
        'Nie udało się zmienić przypomnienia notatki:',
        error
      )

      showCustomAlert(
        'Nie udało się zmienić przypomnienia. Spróbuj ponownie.'
      )
    }
  }


  const updateNoteReminder = async (
    noteId,
    field,
    value
  ) => {

    try {
      const savedJob =
        await updateSupabaseJobNote(
          editedJob.id,
          noteId,
          {
            reminderEnabled: true,
            [field]: value,
          }
        )

      setEditedJob(savedJob)

      onUpdate(savedJob, {
        skipSupabase: true,
      })
    } catch (error) {
      console.error(
        'Nie udało się zmienić terminu przypomnienia:',
        error
      )

      showCustomAlert(
        'Nie udało się zmienić terminu przypomnienia. Spróbuj ponownie.'
      )
    }
  }


  const toggleNote = async (
    noteId
  ) => {

    const note =
      (editedJob.notes || []).find(
        (item) =>
          String(item.id) === String(noteId)
      )

    if (!note) {
      return
    }

    try {
      const savedJob =
        await updateSupabaseJobNote(
          editedJob.id,
          noteId,
          {
            done: !Boolean(note.done),
          }
        )

      setEditedJob(savedJob)

      onUpdate(savedJob, {
        skipSupabase: true,
      })
    } catch (error) {
      console.error(
        'Nie udało się zmienić statusu notatki:',
        error
      )

      showCustomAlert(
        'Nie udało się zmienić statusu notatki. Spróbuj ponownie.'
      )
    }
  }

  const removeNote = async (
    noteId
  ) => {
    if (!noteId || !editedJob?.id) return

    // Usuwamy od razu — bez zależności od okna potwierdzenia,
    // które na telefonie mogło blokować dalsze wykonanie.
    try {
      const savedJob =
        await deleteSupabaseJobNote(
          editedJob.id,
          noteId
        )

      setEditedJob(savedJob)

      onUpdate(savedJob, {
        skipSupabase: true,
      })
    } catch (error) {
      console.error(
        'Nie udało się usunąć notatki z Supabase:',
        error
      )

      showCustomAlert(
        'Nie udało się usunąć zadania. Spróbuj ponownie.'
      )
    }
  }


  return (
    <div className="sub-page job-detail-page">
      <div className="job-detail-sticky">
        <button type="button" className="job-detail-back" onClick={onBack}>
          ← Wróć
        </button>
        <button
          type="button"
          className="job-detail-edit-icon"
          onClick={() => setEditing(!editing)}
          aria-label={editing ? 'Anuluj edycję' : 'Edytuj realizację'}
          title={editing ? 'Anuluj edycję' : 'Edytuj realizację'}
        >
          {editing ? <X size={20} strokeWidth={1.75} /> : <Pencil size={19} strokeWidth={1.75} />}
        </button>
      </div>

      <header className="job-detail-header">
        <div className="job-detail-eyebrow">REALIZACJA</div>
        <h1>{capitalizeDisplay(editedJob.name)}</h1>
        <div className="job-detail-location">{capitalizeDisplay(editedJob.location || 'Brak lokalizacji')}</div>

        {editedJob.clientId && (
          <div className="job-detail-client">
            <User size={16} strokeWidth={1.75} />
            <span>
              {(clients || []).find((client) => String(client.id) === String(editedJob.clientId))?.shortName ||
                (clients || []).find((client) => String(client.id) === String(editedJob.clientId))?.name ||
                'Klient'}
            </span>
          </div>
        )}

        <div className="job-detail-pills">
          <span className={'job-detail-pill job-detail-pill-status job-detail-pill-' + normalizeJobStage(editedJob).toLowerCase().replaceAll(' ', '-')}>
            <span className="job-detail-pill-dot" />
            {normalizeJobStage(editedJob)}
          </span>
          {editedJob.priority && editedJob.priority !== 'normal' && (
            <span className={'job-detail-pill job-detail-pill-priority job-detail-pill-priority-' + editedJob.priority}>
              <span className="job-detail-pill-dot" />
              {editedJob.priority === 'urgent' ? 'Pilny' : 'Wysoki'}
            </span>
          )}
          {editedJob.plannedEndDate && (
            <span className={'job-detail-pill job-detail-pill-deadline' + (editedJob.plannedEndDate < getTodayString() ? ' is-overdue' : '')}>
              {editedJob.plannedEndDate < getTodayString() ? 'Po terminie' : formatDeadlineShort(editedJob.plannedEndDate)}
            </span>
          )}
        </div>
      </header>

      {editing && (
        <div
          className="jobs-page-form-backdrop job-detail-edit-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setEditing(false)
          }}
        >
          <div
            className="jobs-page-form-sheet job-detail-edit-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="jobs-page-edit-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="finance-cost-sheet-handle" aria-hidden="true" />
            <div className="finance-cost-sheet-header">
              <div>
                <h2 id="jobs-page-edit-title">Edytuj realizację</h2>
                <p>Zmień podstawowe dane realizacji</p>
              </div>
              <button type="button" className="finance-cost-sheet-close" onClick={() => setEditing(false)} aria-label="Zamknij">
                <X size={20} strokeWidth={1.75} />
              </button>
            </div>

            <div className="job-detail-edit-fields">
              <label>
                <span>Nazwa realizacji</span>
                <input
                  className="job-detail-edit-input"
                  value={editedJob.name}
                  onChange={(e) => setEditedJob({ ...editedJob, name: e.target.value })}
                />
              </label>

              <label>
                <span>Lokalizacja / statek</span>
                <input
                  className="job-detail-edit-input"
                  value={editedJob.location}
                  onChange={(e) => setEditedJob({ ...editedJob, location: e.target.value })}
                />
              </label>

              <label>
                <span>Klient</span>
                <select
                  className="job-detail-edit-input"
                  value={editedJob.clientId || ''}
                  onChange={(e) => setEditedJob({ ...editedJob, clientId: e.target.value || null })}
                >
                  <option value="">Brak przypisania</option>
                  {(clients || []).map((client) => (
                    <option key={client.id} value={client.id}>{client.name}</option>
                  ))}
                </select>
              </label>

              <label>
                <span>Priorytet</span>
                <select
                  className="job-detail-edit-input"
                  value={editedJob.priority || 'normal'}
                  onChange={(e) => setEditedJob({ ...editedJob, priority: e.target.value })}
                >
                  <option value="normal">Normalny</option>
                  <option value="high">Wysoki</option>
                  <option value="urgent">Pilny</option>
                </select>
              </label>

              <div className="job-detail-edit-section">
                <div className="job-detail-edit-section-title">ILOŚĆ MATERIAŁU</div>
                <label>
                  <span>Rury (MB)</span>
                  <input
                    className="job-detail-edit-input"
                    type="text"
                    inputMode="decimal"
                    value={quantityInputValue(editedJob.quantities?.mb)} placeholder="0"
                    onChange={(e) => setEditedJob({
                      ...editedJob,
                      quantities: {
                        ...(editedJob.quantities || {}),
                        mb: e.target.value,
                      },
                    })}
                  />
                </label>
                <label>
                  <span>Kanały (m²)</span>
                  <input
                    className="job-detail-edit-input"
                    type="text"
                    inputMode="decimal"
                    value={quantityInputValue(editedJob.quantities?.m2)} placeholder="0"
                    onChange={(e) => setEditedJob({
                      ...editedJob,
                      quantities: {
                        ...(editedJob.quantities || {}),
                        m2: e.target.value,
                      },
                    })}
                  />
                </label>
                <small>Rury rozliczane są według stawki za MB (100 zł), a kanały według stawki za m² (220 zł). Stawki pozostają bez zmian.</small>
              </div>

              <div className="job-detail-edit-section">
                <div className="job-detail-edit-section-title">PLANOWANIE REALIZACJI</div>
                <div className="job-detail-edit-grid">
                  <label>
                    <span>Start</span>
                    <input
                      type="date"
                      value={editedJob.plannedStartDate || ''}
                      onChange={(e) => setEditedJob({ ...editedJob, plannedStartDate: e.target.value || null })}
                    />
                  </label>
                  <label>
                    <span>Koniec</span>
                    <input
                      type="date"
                      value={editedJob.plannedEndDate || ''}
                      min={editedJob.plannedStartDate || undefined}
                      onChange={(e) => setEditedJob({ ...editedJob, plannedEndDate: e.target.value || null })}
                    />
                  </label>
                </div>
                <small>Terminarz pokaże tę realizację w zaplanowanym okresie.</small>
              </div>

              <div className="job-detail-edit-section">
                <div className="job-detail-edit-section-title">EKIPA PRZYPISANA DO ROBOTY</div>
                <label>
                  <span>Stała ekipa</span>
                  <select
                    className="job-detail-edit-input"
                    value={editedJob.assignedTeamId || ''}
                    onChange={(e) => {
                      const teamId = e.target.value || null
                      const selectedTeam = jobTeams.find((team) => String(team.id) === String(teamId))
                      setEditedJob({
                        ...editedJob,
                        assignedTeamId: teamId,
                        assignedEmployeeIds: selectedTeam?.memberIds || [],
                      })
                    }}
                  >
                    <option value="">Bez stałej ekipy</option>
                    {jobTeams.map((team) => (
                      <option key={team.id} value={team.id}>
                        {team.name} · {team.memberIds.length} {team.memberIds.length === 1 ? 'osoba' : 'osoby'}
                      </option>
                    ))}
                  </select>
                </label>

                {organizationMembers.length > 0 && (
                  <div className="job-detail-edit-members">
                    {organizationMembers
                      .filter((member, index, members) => {
                        const displayName = String(member.display_name || member.email || 'Pracownik').trim().toLocaleLowerCase('pl-PL')
                        return members.findIndex((candidate) =>
                          String(candidate.display_name || candidate.email || 'Pracownik').trim().toLocaleLowerCase('pl-PL') === displayName
                        ) === index
                      })
                      .map((member) => {
                      const checked = (editedJob.assignedEmployeeIds || []).map(String).includes(String(member.user_id))
                      return (
                        <label key={member.user_id} className={checked ? 'is-checked' : ''}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              const current = Array.isArray(editedJob.assignedEmployeeIds)
                                ? editedJob.assignedEmployeeIds.map(String)
                                : []
                              const next = e.target.checked
                                ? [...new Set([...current, String(member.user_id)])]
                                : current.filter((id) => id !== String(member.user_id))
                              setEditedJob({ ...editedJob, assignedEmployeeIds: next })
                            }}
                          />
                          <span>{member.display_name || member.email || 'Pracownik'}</span>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="jobs-page-form-actions">
              <button type="button" className="jobs-page-form-cancel" onClick={() => setEditing(false)}>Anuluj</button>
              <button type="button" className="jobs-page-form-save" onClick={saveChanges}>Zapisz zmiany</button>
            </div>
          </div>
        </div>
      )}

      {editedJob.completed && editedJob.completedAt && (
        <div className="job-detail-completed-date">
          Zakończona {formatDate(editedJob.completedAt)}
        </div>
      )}

      <section className="job-detail-card job-detail-stage-card">
        <div className="job-detail-card-title-row">
          <div>
            <div className="job-detail-label">ETAP</div>
            <h2>Etap realizacji</h2>
          </div>
          <strong className="job-detail-progress-percent">{formatDisplayNumber(editedJob.progress, { maximumFractionDigits: 0 })}%</strong>
        </div>

        <div className="job-detail-stepper" aria-label="Etap realizacji">
          {JOB_STAGES.map((stage, index) => {
            const currentIndex = JOB_STAGES.indexOf(normalizeJobStage(editedJob))
            const completed = index < currentIndex
            const active = index === currentIndex
            return (
              <div
                key={stage}
                className={'job-detail-step ' + (completed ? 'is-complete ' : '') + (active ? 'is-active' : '')}
              >
                <span className="job-detail-step-dot">{completed ? '✓' : ''}</span>
                <strong>{stage}</strong>
              </div>
            )
          })}
        </div>

        <div className="job-detail-current-stage">
          Aktualny etap: <strong>{normalizeJobStage(editedJob)}</strong>
        </div>

        <div className="job-detail-progress">
          <div className="job-detail-progress-head">
            <span>Postęp</span>
            <strong>{formatDisplayNumber(editedJob.progress, { maximumFractionDigits: 0 })}%</strong>
          </div>
          <div className="job-detail-progress-bar">
            <div className="job-detail-progress-fill" style={{ width: Math.max(0, Math.min(100, Number(editedJob.progress) || 0)) + '%' }} />
          </div>
          {!editing && normalizeJobStage(editedJob) !== 'Zakończone' && (
            <div className="job-detail-quick-progress">
              <button
                type="button"
                className="jobs-page-form-cancel"
                onClick={() => updateProgressBy(-5)}
                disabled={Number(editedJob.progress || 0) <= 0}
              >
                −5%
              </button>
              <button
                type="button"
                className="jobs-page-form-save"
                onClick={() => updateProgressBy(5)}
                disabled={Number(editedJob.progress || 0) >= 100}
              >
                +5%
              </button>
            </div>
          )}
        </div>

        {!editing && (
          <label className="job-detail-stage-edit">
            <span>Aktualny etap</span>
            <select
              value={normalizeJobStage(editedJob)}
              onChange={(e) => { void changeStage(e.target.value) }}
            >
              {JOB_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
            </select>
          </label>
        )}

        {editing && (
          <label className="job-detail-stage-edit">
            <span>Aktualny etap</span>
            <select
              value={normalizeJobStage(editedJob)}
              onChange={(e) => {
                const value = e.target.value
                setEditedJob({
                  ...editedJob,
                  status: value,
                  completed: value === 'Zakończone',
                  completedAt: value === 'Zakończone' ? (editedJob.completedAt || getTodayString()) : null,
                })
              }}
            >
              {JOB_STAGES.map((stage) => <option key={stage} value={stage}>{stage}</option>)}
            </select>
          </label>
        )}
      </section>

      <section className="job-detail-card">
        <div className="job-detail-card-title-row">
          <div>
            <div className="job-detail-label">ZAKRES</div>
            <h2>Zakres realizacji</h2>
          </div>
        </div>

        <div className="job-detail-quantities">
          {[
            ['mb', 'MB', parseDecimal(editedJob.quantities?.mb)],
            ['m2', 'm²', parseDecimal(editedJob.quantities?.m2)],
            ['kg', 'kg', parseDecimal(editedJob.quantities?.kg)],
          ].filter(([, , value]) => editing || value > 0).map(([field, label, value]) => (
            <div className="job-detail-quantity" key={field}>
              <span>{label}</span>
              {editing ? (
                <input
                  inputMode="decimal"
                  value={quantityInputValue(editedJob.quantities?.[field])} placeholder="0"
                  onChange={(e) => updateQuantity(field, e.target.value)}
                />
              ) : (
                <strong>{formatDisplayNumber(value)}</strong>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="job-detail-card">
        <div className="job-detail-card-title-row">
          <div>
            <div className="job-detail-label">STAWKI</div>
            <h2>Stawki i wartość</h2>
          </div>
        </div>

        <div className="job-detail-rates">
          {[
            ['mb', 'MB', parseDecimal(editedJob.quantities?.mb), Number(editedJob.rates?.mb || 0)],
            ['m2', 'm²', parseDecimal(editedJob.quantities?.m2), Number(editedJob.rates?.m2 || 0)],
            ['kg', 'kg', parseDecimal(editedJob.quantities?.kg), Number(editedJob.rates?.kg || 0)],
          ].filter(([, , quantity]) => quantity > 0).map(([field, label, quantity, rate]) => (
            <div className="job-detail-rate-row" key={field}>
              <div className="job-detail-rate-main">
                <span>{label}</span>
                <strong>
                  {formatDisplayNumber(quantity)} × {formatDisplayMoney(rate)}
                </strong>
              </div>
              {editing ? (
                <input
                  inputMode="decimal"
                  value={editedJob.rates?.[field] ?? ''}
                  onChange={(e) => updateRate(field, e.target.value)}
                />
              ) : (
                <strong className="job-detail-rate-total">{formatDisplayMoney(quantity * rate)}</strong>
              )}
            </div>
          ))}
          <div className="job-detail-total-row">
            <span>Łączna wartość <small>netto</small></span>
            <strong>{formatDisplayMoney(jobRevenue)}</strong>
          </div>
        </div>
      </section>

      <section className="job-detail-card job-detail-time-card">
        <div className="job-detail-card-title-row">
          <div>
            <div className="job-detail-label">CZAS REALIZACJI</div>
            <h2>Czas pracy</h2>
          </div>
          <strong className="job-detail-time-total">{formatDuration(effectiveLaborMinutes)}</strong>
        </div>

        <div className="job-detail-calendar-time-summary">
          <div>
            <span>Z terminarza</span>
            <strong>{formatDuration(calendarLaborMinutes)} roboczogodz.</strong>
          </div>
          <div>
            <span>Pomiar na robocie</span>
            <strong>{formatDuration(teamLaborMinutes)}</strong>
          </div>
        </div>

        <div className="job-detail-time-summary">
          {[
            ['transport', 'Transport', Truck],
            ['warehouse', 'Magazyn', Package],
            ['assembly', 'Montaż', Wrench],
          ].map(([type, label, Icon]) => (
            <div key={type}>
              <Icon size={18} strokeWidth={1.75} />
              <span>{label}</span>
              <strong>{formatDuration(timeByType[type])}</strong>
            </div>
          ))}
        </div>

        <section className="job-detail-manual-time">
          <div className="job-detail-manual-time-heading">
            <div>
              <h3>Dodaj czas ręcznie</h3>
              <p>Uzupełnij czas, którego nie ma w terminarzu ani w pomiarach.</p>
            </div>
            <span className="job-detail-manual-time-tag">Wpis ręczny</span>
          </div>
          <div className="job-detail-manual-time-list">
            {[
              ['transport', 'Transport', Truck],
              ['warehouse', 'Magazyn', Package],
              ['assembly', 'Montaż', Wrench],
            ].map(([type, label, Icon]) => (
              <div className="job-detail-manual-time-card" key={type}>
                <div className="job-detail-manual-time-card-title">
                  <Icon size={19} strokeWidth={1.8} />
                  <strong>{label}</strong>
                </div>
                <div className="job-detail-manual-time-fields">
                  <label>
                    <span>Godziny</span>
                    <input type="number" min="0" max="24" step="1" inputMode="numeric" placeholder="0" value={manualTimeInputs[type].hours} onChange={(event) => setManualTimeInputs((current) => ({ ...current, [type]: { ...current[type], hours: event.target.value } }))} />
                  </label>
                  <label>
                    <span>Minuty</span>
                    <input type="number" min="0" max="59" step="1" inputMode="numeric" placeholder="0" value={manualTimeInputs[type].minutes} onChange={(event) => setManualTimeInputs((current) => ({ ...current, [type]: { ...current[type], minutes: event.target.value } }))} />
                  </label>
                </div>
                <button type="button" disabled={manualTimeSaving} onClick={() => saveManualTime(type)}>
                  {manualTimeSaving ? 'Zapisywanie…' : 'Dodaj czas'}
                </button>
              </div>
            ))}
          </div>
        </section>

        {jobTimeEntries.some((entry) => entry.employeeName === 'Ekipa (wpis ręczny)') && (
          <div className="job-detail-manual-history">
            <h4>Ręcznie dodane wpisy</h4>
            {jobTimeEntries
              .filter((entry) => entry.employeeName === 'Ekipa (wpis ręczny)')
              .sort((a, b) => new Date(b.createdAt || b.startedAt) - new Date(a.createdAt || a.startedAt))
              .map((entry) => {
                const label = entry.timeType === 'transport' ? 'Transport' : entry.timeType === 'warehouse' ? 'Magazyn' : 'Montaż'
                const isEditing = String(editingManualTime?.id) === String(entry.id)
                return (
                  <div className="job-detail-manual-history-item" key={entry.id}>
                    <div className="job-detail-manual-history-top">
                      <div>
                        <strong>{label}</strong>
                        <span>{formatDuration(entry.durationMinutes)}</span>
                      </div>
                      <div className="job-detail-manual-history-actions">
                        <button type="button" onClick={() => isEditing ? setEditingManualTime(null) : beginEditManualTime(entry)}>
                          {isEditing ? 'Anuluj' : 'Edytuj'}
                        </button>
                        <button type="button" className="is-delete" onClick={() => removeTimeEntry(entry)}>Usuń</button>
                      </div>
                    </div>
                    {isEditing && (
                      <div className="job-detail-manual-edit">
                        <label><span>Godziny</span><input type="number" min="0" max="24" step="1" inputMode="numeric" value={editingManualTime.hours} onChange={(event) => setEditingManualTime((current) => ({ ...current, hours: event.target.value }))} /></label>
                        <label><span>Minuty</span><input type="number" min="0" max="59" step="1" inputMode="numeric" value={editingManualTime.minutes} onChange={(event) => setEditingManualTime((current) => ({ ...current, minutes: event.target.value }))} /></label>
                        <button type="button" disabled={manualTimeUpdating} onClick={saveEditedManualTime}>{manualTimeUpdating ? 'Zapisywanie…' : 'Zapisz zmianę'}</button>
                      </div>
                    )}
                  </div>
                )
              })}
          </div>
        )}

        <div className="job-detail-time-list">
          {[
            ['transport', 'Transport', Truck],
            ['warehouse', 'Magazyn', Package],
            ['assembly', 'Montaż', Wrench],
          ].map(([type, label, Icon]) => {
            const activeEntry = activeTimerFor('team', type)
            return (
              <div className="job-detail-time-row" key={type}>
                <div className="job-detail-time-name">
                  <div className="job-detail-time-name-line">
                    <Icon size={19} strokeWidth={1.75} />
                    <strong>{label}</strong>
                  </div>
                  <span>{activeEntry ? 'Pomiar aktywny' : 'Pomiar zatrzymany'}</span>
                </div>
                <strong className="job-detail-time-value">{formatDuration(timeByType[type])}</strong>
                {activeEntry ? (
                  <button type="button" className="job-detail-time-button is-stop" onClick={() => stopTimer(activeEntry)}>Stop</button>
                ) : (
                  <button type="button" className="job-detail-time-button" onClick={() => startTimer(type)}>Start</button>
                )}
              </div>
            )
          })}
        </div>

        <div className="job-detail-team-row">
          <Users size={19} strokeWidth={1.75} />
          <span>Ekipa — {teamSize} {teamSize === 1 ? 'osoba' : 'osoby'}</span>
          {assignedTeamMembers.length > 0 && (
            <small>{assignedTeamMembers.map((member) => member.display_name || member.email || 'Pracownik').join(', ')}</small>
          )}
        </div>
      </section>

      <section className="job-detail-card">
        <div className="job-detail-card-title-row">
          <div>
            <div className="job-detail-label">FAKTURA</div>
            <h2>Faktura</h2>
          </div>
          <span className="job-detail-muted">
            {linkedInvoice ? (getInvoiceRemaining(linkedInvoice) <= 0.01 ? 'Zapłacona' : 'Do rozliczenia') : 'Brak faktury'}
          </span>
        </div>
        {linkedInvoice ? (
          <button type="button" className="job-detail-list-row" onClick={() => onOpenInvoice?.(linkedInvoice)}>
            <FileText size={19} strokeWidth={1.75} />
            <span>{linkedInvoice.invoiceNumber || 'Faktura'} · {formatDisplayMoney(Number(linkedInvoice.grossAmount || 0))}</span>
            <ChevronRight size={18} strokeWidth={1.75} />
          </button>
        ) : (
          <>
            <p className="job-detail-muted-block">Obsługa faktury i płatności znajduje się w zakładce Faktury.</p>
            {(normalizeJobStage(editedJob) === 'Odbiór' || normalizeJobStage(editedJob) === 'Zakończone') && (
              <button type="button" className="job-detail-primary-text-button" onClick={() => onCreateInvoice?.(editedJob)}>
                + Utwórz fakturę
              </button>
            )}
          </>
        )}
      </section>

      <section className="job-detail-card">
        <details className="job-detail-accordion">
          <summary>
            <span><FileText size={19} strokeWidth={1.75} /> Załączniki do realizacji</span>
            <ChevronDown size={18} strokeWidth={1.75} />
          </summary>
          <div className="job-detail-accordion-body">
            {[
              ['material', 'Dokument materiałowy'],
              ['assembly', 'Dokument montażowy'],
            ].map(([type, label]) => {
              const document = editedJob.documents?.[type]
              return (
                <div className="job-detail-document-row" key={type}>
                  <FileText size={19} strokeWidth={1.75} />
                  <span>{document?.name || label}</span>
                  {document?.url ? (
                    <a href={document.url} target="_blank" rel="noreferrer" aria-label={'Otwórz ' + label}>
                      <ChevronRight size={18} strokeWidth={1.75} />
                    </a>
                  ) : (
                    <button type="button" onClick={() => {
                      const input = type === 'material' ? materialInputRef.current : assemblyInputRef.current
                      input?.click()
                    }} aria-label={'Dodaj ' + label}>
                      <ChevronRight size={18} strokeWidth={1.75} />
                    </button>
                  )}
                  {document?.url && (
                    <button type="button" className="job-detail-inline-delete" onClick={() => removeDocument(type)} aria-label={'Usuń ' + label}>
                      <Trash2 size={17} strokeWidth={1.75} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </details>
        <input ref={materialInputRef} type="file" hidden onChange={(e) => addDocument('material', e.target.files?.[0])} />
        <input ref={assemblyInputRef} type="file" hidden onChange={(e) => addDocument('assembly', e.target.files?.[0])} />
      </section>

      <Suspense fallback={<p aria-live="polite" className="job-detail-muted-block">Wczytywanie dokumentów…</p>}>
        <JobDocuments job={editedJob} clients={clients} company={company} />
      </Suspense>

      <section className="job-detail-card">
        <details className="job-detail-accordion">
          <summary>
            <span><ClipboardList size={19} strokeWidth={1.75} /> Dokumentacja</span>
            <ChevronDown size={18} strokeWidth={1.75} />
          </summary>
          <div className="job-detail-accordion-body">
            <div className="job-detail-document-row">
              <ClipboardList size={19} strokeWidth={1.75} />
              <span>{(editedJob.notes || []).length > 0 ? 'Notatki i zadania' : 'Brak notatek i zadań'}</span>
              <ChevronRight size={18} strokeWidth={1.75} />
            </div>
            <div className="job-detail-document-row">
              <FileText size={19} strokeWidth={1.75} />
              <span>{linkedInvoice ? 'Powiązana faktura' : 'Brak powiązanej faktury'}</span>
              <ChevronRight size={18} strokeWidth={1.75} />
            </div>
          </div>
        </details>
      </section>

      <section className="job-detail-card job-detail-photos-card" tabIndex={0} onPaste={handleMainPhotoPaste}>
        <div className="job-detail-card-title-row">
          <div>
            <div className="job-detail-label">DOKUMENTY</div>
            <h2>Zdjęcia</h2>
          </div>
          <button type="button" className="job-detail-primary-text-button" onClick={() => photoInputRef.current?.click()}>
            <Camera size={18} strokeWidth={1.75} /> Dodaj zdjęcie
          </button>
        </div>

        <div className="job-detail-main-photo">
          <div className="job-detail-subtitle">Zdjęcie główne</div>
          {editedJob.mainPhoto?.url ? (
            <div className="job-detail-main-photo-wrap">
              <img src={editedJob.mainPhoto.url} alt={editedJob.mainPhoto.name || editedJob.name} onClick={() => setPhotoPreview({ url: editedJob.mainPhoto.url, name: editedJob.mainPhoto.name || editedJob.name })} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setPhotoPreview({ url: editedJob.mainPhoto.url, name: editedJob.mainPhoto.name || editedJob.name }) }} />
              <button type="button" className="job-detail-inline-delete" onClick={removeMainPhoto} aria-label="Usuń zdjęcie główne">
                <Trash2 size={17} strokeWidth={1.75} />
              </button>
            </div>
          ) : (
            <button type="button" className="job-detail-main-photo-empty" onClick={() => mainPhotoInputRef.current?.click()}>
              <Camera size={20} strokeWidth={1.75} />
              <span>Dodaj zdjęcie główne</span>
            </button>
          )}
        </div>

        <div className="job-detail-photo-divider" />

        {(editedJob.photos || []).length > 0 ? (
          <div className="job-detail-photo-grid">
            {(editedJob.photos || []).map((photo) => (
              <div className="job-detail-photo-item" key={photo.id}>
                <img src={photo.url} alt={photo.name || editedJob.name} onClick={() => setPhotoPreview({ url: photo.url, name: photo.name || editedJob.name })} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') setPhotoPreview({ url: photo.url, name: photo.name || editedJob.name }) }} />
                <button type="button" onClick={() => renamePhoto(photo.id)} aria-label="Zmień nazwę zdjęcia" title="Zmień nazwę">
                  <Pencil size={15} strokeWidth={1.75} />
                </button>
                <button type="button" onClick={() => removePhoto(photo.id)} aria-label="Usuń zdjęcie">
                  <Trash2 size={15} strokeWidth={1.75} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="job-detail-empty-line">Brak zdjęć</div>
        )}

        <input ref={photoInputRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addPhoto(e.target.files?.[0])} />
        <input ref={mainPhotoInputRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => addMainPhoto(e.target.files?.[0])} />
      </section>

      <section className="job-detail-card">
        <div className="job-detail-card-title-row">
          <div>
            <div className="job-detail-label">ROZLICZENIE</div>
            <h2>Wynik realizacji</h2>
          </div>
        </div>

        <div className="job-detail-result-grid">
          <div><span>Przychód</span><strong>{formatDisplayMoney(jobRevenue)}</strong></div>
          <div><span>Koszty</span><strong>{formatDisplayMoney(effectiveJobCosts)}</strong></div>
          <div><span>Robocizna</span><strong>{formatDisplayMoney(effectiveLaborCost)}</strong></div>
          <div className="is-profit"><span>Zysk</span><strong>{formatDisplayMoney(jobProfit)}</strong></div>
        </div>

        <div className="job-detail-result-rows">
          <div><span>Marża</span><strong>{formatDisplayNumber(jobMargin, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</strong></div>
          <div><span>Materiały/inne</span><strong>{formatDisplayMoney(materialOtherCost)}</strong></div>
          <div><span>Robocizna / przychód</span><strong>{formatDisplayNumber(laborShareOfRevenue, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</strong></div>
          <div><span>Roboczogodziny</span><strong>{formatDisplayNumber(effectiveLaborMinutes / 60, { maximumFractionDigits: 2 })} h</strong></div>
          <div><span>Zysk / roboczogodz.</span><strong>{formatDisplayMoney(profitPerLaborHour)}</strong></div>
        </div>
      </section>

      <section className="job-detail-card">
        <details className="job-detail-accordion">
          <summary>
            <span><Users size={19} strokeWidth={1.75} /> Podział zysku</span>
            <ChevronDown size={18} strokeWidth={1.75} />
          </summary>

          <div className="job-detail-profit-share-body">
            <div className="job-detail-profit-share-people">
              {currentProfitShares.map((share, index) => (
                <div className="job-detail-profit-share-person" key={share.employeeId || index}>
                  <span>{share.employeeName || 'Osoba'}</span>
                  <div className="job-detail-profit-input">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      inputMode="numeric"
                      value={share.percentage}
                      onChange={(e) => {
                        const value = Number(e.target.value)
                        setJobProfitShares((current) => {
                          const source = current.length > 0 ? current : initializeProfitShares()
                          return source.map((item, itemIndex) => item === share || itemIndex === index
                            ? { ...item, percentage: Number.isFinite(value) ? value : 0 }
                            : item)
                        })
                      }}
                    />
                    <span>%</span>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="job-detail-light-button"
              onClick={() => setJobProfitShares([
                { employeeId: 'profit:lukasz', employeeName: 'Łukasz', percentage: 50 },
                { employeeId: 'profit:pawel', employeeName: 'Paweł', percentage: 50 },
              ])}
            >
              Ustaw 50 / 50
            </button>

            <button type="button" className="job-detail-primary-button" onClick={saveProfitShares} disabled={profitShareSaving}>
              {profitShareSaving ? 'Zapisywanie…' : 'Zapisz podział'}
            </button>

            <div className="job-detail-profit-results">
              {individualProfitHours.map((share) => (
                <div key={share.employeeId}>
                  <span>{share.employeeName || 'Osoba'}</span>
                  <strong>{formatDisplayMoney(share.profit)}</strong>
                </div>
              ))}
            </div>
          </div>
        </details>
      </section>

      <section className="job-detail-profitability">
        <span className={'job-detail-profitability-pill ' + (profitabilityAlerts.length ? 'has-alerts ' + profitabilityAlerts[0].level : 'is-ok')}>
          <span className="job-detail-profitability-dot" />
          {profitabilityAlerts.length
            ? 'Alerty: ' + formatDisplayNumber(profitabilityAlerts.length)
            : 'Rentowność pod kontrolą'}
        </span>
      </section>

      <section className="job-detail-card job-detail-costs-card">
        <div className="job-detail-card-title-row">
          <h2>Koszty</h2>
          {!showCostForm && (
            <button type="button" className="job-detail-primary-text-button" onClick={() => setShowCostForm(true)}>
              + Dodaj koszt
            </button>
          )}
        </div>

        <div className="job-detail-three-metrics">
          <div><span>WARTOŚĆ</span><strong>{formatDisplayMoney(jobRevenue)}</strong></div>
          <div><span>KOSZTY</span><strong>{formatDisplayMoney(effectiveJobCosts)}</strong></div>
          <div><span>ZYSK</span><strong>{formatDisplayMoney(jobProfit)}</strong></div>
        </div>

        {jobCosts.length === 0 ? (
          <div className="job-detail-empty-line">Brak kosztów</div>
        ) : (
          <div className="job-detail-cost-list">
            {jobCosts.map((cost) => (
              <div className="job-detail-cost-row" key={cost.id}>
                <div>
                  <strong>{cost.description}</strong>
                  <span>
                    {cost.costType === 'material' ? 'Materiał' : cost.costType === 'hours' ? 'Robocizna' : 'Inny koszt'}
                    {cost.employeeName ? ' · ' + cost.employeeName : ''}
                    {' · '}{formatDisplayNumber(cost.quantity)} {cost.unit} × {formatDisplayMoney(cost.unitCost)}
                    {cost.costDate ? ' · ' + formatDate(cost.costDate) : ''}
                  </span>
                </div>
                <div className="job-detail-cost-actions">
                  <strong>{formatDisplayMoney(cost.totalCost)}</strong>
                  <button type="button" className="job-detail-icon-button" onClick={() => startEditJobCost(cost)} aria-label="Edytuj koszt">
                    <Pencil size={16} strokeWidth={1.75} />
                  </button>
                  <button type="button" className="job-detail-icon-button is-danger" onClick={() => removeJobCost(cost)} aria-label="Usuń koszt">
                    <Trash2 size={16} strokeWidth={1.75} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="job-detail-card job-detail-tasks-card">
        <div className="job-detail-card-title-row">
          <h2>Zadania</h2>
          {!showNoteForm && (
            <button type="button" className="job-detail-primary-text-button" onClick={addNote}>
              + Dodaj zadanie
            </button>
          )}
        </div>

        {showNoteForm && (
          <div className="job-detail-task-form">
            <label>
              <span>Zadanie</span>
              <input
                className="job-detail-edit-input"
                type="text"
                placeholder="Co trzeba zrobić?"
                value={newNote.text}
                autoFocus
                onChange={(e) => setNewNote({ ...newNote, text: e.target.value })}
              />
            </label>
            <div className="job-detail-edit-grid">
              <label>
                <span>Odpowiedzialny</span>
                <select className="job-detail-edit-input" value={newNote.assignee || ''} onChange={(e) => setNewNote({ ...newNote, assignee: e.target.value })}>
                  <option value="">Nieprzypisane</option>
                  {DEVICE_USERS.map((user) => <option key={user} value={user}>{user}</option>)}
                </select>
              </label>
              <label>
                <span>Priorytet</span>
                <select className="job-detail-edit-input" value={newNote.priority || 'normal'} onChange={(e) => setNewNote({ ...newNote, priority: e.target.value })}>
                  <option value="normal">Normalny</option>
                  <option value="high">Wysoki</option>
                  <option value="urgent">Pilny</option>
                </select>
              </label>
            </div>
            <div className="job-detail-task-actions">
              <button type="button" className="job-detail-primary-button" disabled={!newNote.text.trim()} onClick={saveNote}>Zapisz zadanie</button>
              <button type="button" className="job-detail-light-button" onClick={() => setShowNoteForm(false)}>Anuluj</button>
            </div>
          </div>
        )}

        {(editedJob.notes || []).length === 0 ? (
          <div className="job-detail-empty-line">Brak zadań</div>
        ) : (
          <div className="job-detail-task-list">
            {[...(editedJob.notes || [])].sort((a, b) => {
              if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1
              const priorityOrder = { urgent: 3, high: 2, normal: 1 }
              const priorityA = priorityOrder[String(a.priority || 'normal').toLowerCase()] || 1
              const priorityB = priorityOrder[String(b.priority || 'normal').toLowerCase()] || 1
              if (priorityA !== priorityB) return priorityB - priorityA
              const dateA = a.reminderEnabled && a.date ? a.date : ''
              const dateB = b.reminderEnabled && b.date ? b.date : ''
              return dateA.localeCompare(dateB)
            }).map((note) => (
              <div className={'job-detail-task-row ' + (note.done ? 'is-done' : '')} key={note.id}>
                <button
                  type="button"
                  className="job-detail-task-check"
                  onClick={() => toggleNote(note.id)}
                  aria-label={note.done ? 'Oznacz jako niewykonane' : 'Oznacz jako wykonane'}
                >
                  {note.done ? '✓' : ''}
                </button>
                <button type="button" className="job-detail-task-text" onClick={() => startEditNote(note)}>
                  <strong>{note.text}</strong>
                  <span>{note.assignee ? note.assignee + ' · ' : ''}{note.priority === 'urgent' ? 'Pilne' : note.priority === 'high' ? 'Wysoki' : 'Normalny'}{note.date ? ' · ' + formatDate(note.date) : ''}</span>
                </button>
                <button type="button" className="job-detail-icon-button is-danger" onClick={() => removeNote(note.id)} aria-label="Usuń zadanie">
                  <Trash2 size={16} strokeWidth={1.75} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {!editing && nextStage && (
        <div className="job-detail-stage-buttons">
          <button type="button" className="job-detail-primary-button job-detail-stage-next" onClick={() => changeStage(nextStage)}>
            {nextStage === 'Odbiór' ? 'Przejdź do odbioru' : 'Zakończ realizację'}
          </button>
          {JOB_STAGES.indexOf(normalizeJobStage(editedJob)) > 0 && (
            <button
              type="button"
              className="job-detail-light-button job-detail-stage-back"
              onClick={() => {
                const currentIndex = JOB_STAGES.indexOf(normalizeJobStage(editedJob))
                const previousStage = currentIndex > 0 ? JOB_STAGES[currentIndex - 1] : null
                if (previousStage) changeStage(previousStage)
              }}
            >
              Cofnij etap
            </button>
          )}
        </div>
      )}

      {!editing && !nextStage && JOB_STAGES.indexOf(normalizeJobStage(editedJob)) > 0 && (
        <div className="job-detail-stage-buttons">
          <button
            type="button"
            className="job-detail-light-button job-detail-stage-back"
            onClick={() => {
              const currentIndex = JOB_STAGES.indexOf(normalizeJobStage(editedJob))
              const previousStage = currentIndex > 0 ? JOB_STAGES[currentIndex - 1] : null
              if (previousStage) changeStage(previousStage)
            }}
          >
            Cofnij etap
          </button>
        </div>
      )}

      {!editing && (
        <button type="button" className="job-detail-delete-link" onClick={() => onDelete(editedJob)}>
          <Trash2 size={17} strokeWidth={1.75} /> Usuń realizację
        </button>
      )}

      {showCostForm && (
        <div
          className="job-detail-sheet-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) resetCostForm()
          }}
        >
          <div className="finance-cost-sheet job-detail-cost-sheet" role="dialog" aria-modal="true">
            <div className="finance-cost-sheet-handle" />
            <div className="finance-cost-sheet-header">
              <div>
                <h2>{editingCostId ? 'Edytuj koszt' : 'Dodaj koszt'}</h2>
                <p>Uzupełnij dane kosztu realizacji</p>
              </div>
              <button type="button" className="finance-cost-sheet-close" onClick={resetCostForm} aria-label="Zamknij">
                <X size={20} strokeWidth={1.75} />
              </button>
            </div>

            <div className="job-detail-cost-form">
              <label><span>Rodzaj</span><select value={costForm.costType} onChange={(e) => setCostForm({ ...costForm, costType: e.target.value })}><option value="material">Materiał</option><option value="hours">Robocizna</option><option value="other">Inny koszt</option></select></label>
              <label><span>Nazwa kosztu</span><input value={costForm.description} onChange={(e) => setCostForm({ ...costForm, description: e.target.value })} /></label>
              <div className="job-detail-edit-grid">
                <label><span>Ilość</span><input inputMode="decimal" value={costForm.quantity} onChange={(e) => setCostForm({ ...costForm, quantity: e.target.value })} /></label>
                <label><span>Jednostka</span><input value={costForm.unit} onChange={(e) => setCostForm({ ...costForm, unit: e.target.value })} /></label>
              </div>
              <label><span>Koszt jednostkowy</span><input inputMode="decimal" value={costForm.unitCost} onChange={(e) => setCostForm({ ...costForm, unitCost: e.target.value })} /></label>
              <label><span>Data</span><input type="date" value={costForm.costDate} onChange={(e) => setCostForm({ ...costForm, costDate: e.target.value })} /></label>
              {costForm.costType === 'hours' && (
                <label><span>Pracownik</span><select value={costForm.employeeId} onChange={(e) => {
                  const member = (organizationMembers || []).find((item) => String(item.user_id) === String(e.target.value))
                  setCostForm({ ...costForm, employeeId: e.target.value, employeeName: member?.display_name || member?.email || '' })
                }}>
                  <option value="">Wybierz pracownika</option>
                  {(organizationMembers || []).map((member) => <option key={member.user_id} value={member.user_id}>{member.display_name || member.email || 'Pracownik'}</option>)}
                </select></label>
              )}
            </div>

            <div className="finance-cost-sheet-actions">
              <button type="button" className="finance-cost-sheet-cancel" onClick={resetCostForm}>Anuluj</button>
              <button type="button" className="finance-cost-sheet-save" onClick={saveJobCost}>Zapisz</button>
            </div>
          </div>
        </div>
      )}

      {photoPreview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Podgląd zdjęcia"
          onClick={() => setPhotoPreview(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10000,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            padding: 'max(16px, env(safe-area-inset-top)) 16px max(16px, env(safe-area-inset-bottom))',
            background: 'rgba(8, 16, 30, 0.96)',
          }}
        >
          <div style={{ width: '100%', maxWidth: 900, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <span style={{ color: '#fff', fontSize: 14, overflowWrap: 'anywhere' }}>{photoPreview.name}</span>
            <button
              type="button"
              onClick={() => setPhotoPreview(null)}
              aria-label="Zamknij podgląd zdjęcia"
              style={{ flex: '0 0 auto', width: 44, height: 44, border: 0, borderRadius: 22, background: '#fff', color: '#17243d', fontSize: 28, lineHeight: 1, cursor: 'pointer' }}
            >
              ×
            </button>
          </div>
          <img
            src={photoPreview.url}
            alt={photoPreview.name}
            onClick={(event) => event.stopPropagation()}
            style={{ display: 'block', maxWidth: '100%', maxHeight: 'calc(100dvh - 110px)', objectFit: 'contain', borderRadius: 8 }}
          />
          <span style={{ color: '#cbd5e1', fontSize: 12 }}>Dotknij tła lub ×, aby wrócić do realizacji</span>
        </div>
      )}
    </div>
  )
}


/* =====================================================
   FINANCE ROW
   ===================================================== */

function FinanceRow({
  label,
  quantity,
  rate,
  editing,
  onChange,
}) {

  const value =
    (Number(quantity) || 0) *
    (Number(rate) || 0)


  return (

    <div className={editing ? "finance-row finance-row-editing" : "finance-row"}>

      <div>

        <strong>
          {label}
        </strong>

        <small>
          {quantity} × {rate} zł
        </small>

      </div>


      {editing ? (

        <input

          className="rate-input"

          type="text"

          inputMode="decimal"

          value={
            rate
          }

          onChange={(e) =>
            onChange(
              e.target.value
            )
          }

        />

      ) : (

        <strong>
          {formatMoney(
            value
          )}
        </strong>

      )}

    </div>

  )

}


/* =====================================================
   DOKUMENT
   ===================================================== */

function DocumentRow({
  title,
  document,
  inputRef,
  onAdd,
}) {

  return (

    <div className="document-row">

      <div>

        <strong>
          {title}
        </strong>


        {document && (

          <div className="document-info">

            <span>
              {document.name}
            </span>


            <div
              style={{
                display: 'flex',
                gap: '8px',
                flexWrap: 'wrap',
                marginTop: '6px',
              }}
            >

              <button

                className="document-open"

                onClick={() =>
                  window.open(
                    document.url,
                    '_blank'
                  )
                }

              >
                Podgląd
              </button>


              <a

                href={
                  document.url
                }

                download={
                  document.name || 'dokument'
                }

                className="document-open"

                style={{
                  textDecoration: 'none',
                }}

              >
                ↓ Pobierz
              </a>

            </div>

          </div>

        )}

      </div>


      <button

        className="document-button"

        onClick={() =>
          inputRef.current.click()
        }

      >
        + Dodaj dokument
      </button>


      <input

        ref={
          inputRef
        }

        type="file"

        accept=".pdf,.jpg,.jpeg,.png"

        hidden

        onChange={(e) => {

          onAdd(
            e.target.files[0]
          )

          e.target.value = ''

        }}

      />

    </div>

  )

}


/* =====================================================
   FINANSE
   ===================================================== */

function FinancePage({
  jobs,
  organizationMembers = [],
  dataAccessReady = false,
  settings,
  clients = [],
  invoices = [],
  onOpenJob,
  onOpenInvoice,
  onOpenJobs,
  onOpenInvoices,
}) {

  const categoryOptions =
    (settings?.categories || [
      { name: 'ZUS', enabled: true },
      { name: 'Podatek', enabled: true },
      { name: 'Inne', enabled: true },
    ]).filter((category) => category.enabled !== false)

  const safeCategoryOptions =
    categoryOptions.length > 0
      ? categoryOptions
      : [{ name: 'Inne', enabled: true }]
  // Podział zysku Aeroinstal pozostaje 50/50 między Łukaszem i Pawłem.
  // Członkowie organization_members mogą chwilowo nie zawierać drugiego
  // użytkownika trybu urządzeniowego, więc nie możemy uzależniać podziału
  // zysku od samego rekordu członkostwa.
  const configuredPartnerNames = [
    settings?.users?.first || 'Łukasz',
    settings?.users?.second || 'Paweł',
  ]
    .map((name) => String(name || '').trim())
    .filter(Boolean)

  const partnerNames = [
    ...configuredPartnerNames,
    ...organizationMembers.map((member) => String(member.display_name || member.email || '').trim()),
  ]
    .filter(Boolean)
    .filter((name, index, list) => list.indexOf(name) === index)

  const partnerOne = partnerNames[0] || 'Łukasz'
  const partnerTwo = partnerNames[1] || 'Paweł'
  const hasPartnerSettlement = Boolean(partnerOne && partnerTwo)

  const today = new Date()
  const currentMonthKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`

  const [selectedMonthKey, setSelectedMonthKey] =
    useState(currentMonthKey)

  const [costs, setCosts] = useState([])

  useEffect(() => {
    let cancelled = false

    const loadFinance = async () => {
      try {
        const remoteCosts = await getFinance()
        if (!cancelled) setCosts(remoteCosts)
      } catch (error) {
        console.error('Nie udało się wczytać finansów z Supabase:', error)
      }
    }

    if (!dataAccessReady) return () => { cancelled = true }
    loadFinance()

    return () => {
      cancelled = true
    }
  }, [dataAccessReady])

  useEffect(() => {
    if (!dataAccessReady) return undefined
    const unsubscribe = subscribeToFinance((payload) => {
      if (!payload) return

      const mapCost = (row) => ({
        id: row.id,
        type: row.type,
        amount: Number(row.amount || 0),
        amountBasis: row.amount_basis || null,
        vatRate: row.vat_rate == null ? null : Number(row.vat_rate),
        netAmount: row.net_amount == null ? Number(row.amount || 0) : Number(row.net_amount),
        vatAmount: row.vat_amount == null ? 0 : Number(row.vat_amount),
        grossAmount: row.gross_amount == null ? Number(row.amount || 0) : Number(row.gross_amount),
        category: row.category || null,
        month: row.month || null,
        description: row.description || '',
        paidBy: row.paid_by || null,
        createdAt: row.created_at || null,
      })

      if (payload.eventType === 'INSERT' && payload.new) {
        const incoming = mapCost(payload.new)
        setCosts((currentCosts) =>
          currentCosts.some((cost) => cost.id === incoming.id)
            ? currentCosts
            : [incoming, ...currentCosts]
        )
      }

      if (payload.eventType === 'UPDATE' && payload.new) {
        const incoming = mapCost(payload.new)
        setCosts((currentCosts) =>
          currentCosts.map((cost) =>
            cost.id === incoming.id ? incoming : cost
          )
        )
      }

      if (payload.eventType === 'DELETE' && payload.old?.id) {
        setCosts((currentCosts) =>
          currentCosts.filter((cost) => cost.id !== payload.old.id)
        )
      }
    })

    return unsubscribe
  }, [dataAccessReady])


  const [allJobPayments, setAllJobPayments] = useState([])
  const [partnerSettlements, setPartnerSettlements] = useState([])
  const [partnerTransfers, setPartnerTransfers] = useState([])
  const [profitDistributions, setProfitDistributions] = useState([])
  const [settlementForm, setSettlementForm] = useState({
    lukaszPaid: '',
    pawelPaid: '',
    note: '',
  })
  const [transferForm, setTransferForm] = useState({
    fromPerson: partnerTwo,
    toPerson: partnerOne,
    amount: '',
    note: '',
  })
  const [settlementSaving, setSettlementSaving] = useState(false)
  const settlementSavingRef = useRef(false)
  const [reportBusy, setReportBusy] = useState(false)
  const [reportDistribution, setReportDistribution] = useState(null)
  const [historyOpenId, setHistoryOpenId] = useState(null)

  useEffect(() => {
    let cancelled = false

    const loadPaymentAndSettlementData = async () => {
      try {
        const [payments, settlements, transfers, distributions] = await Promise.all([
          getAllJobPayments(),
          getPartnerSettlements(),
          getPartnerTransfers(),
          getProfitDistributions(),
        ])

        if (!cancelled) {
          setAllJobPayments(payments)
          setPartnerSettlements(settlements)
          setPartnerTransfers(transfers)
          setProfitDistributions(distributions)
        }
      } catch (error) {
        console.error('Nie udało się wczytać płatności lub rozliczeń wspólników:', error)
      }
    }

    if (!dataAccessReady) return () => { cancelled = true }
    loadPaymentAndSettlementData()

    const unsubscribePayments = supabase
      .channel('aeroinstal-finance-job-payments')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'job_payments' },
        (payload) => {
          if (payload.eventType === 'DELETE' && payload.old?.id) {
            setAllJobPayments((current) => current.filter((item) => item.id !== payload.old.id))
            return
          }
          if (payload.new?.id) {
            const incoming = {
              id: payload.new.id,
              jobId: payload.new.job_id,
              invoiceId: payload.new.invoice_id || null,
              amount: Number(payload.new.amount || 0),
              paidAt: payload.new.paid_at || null,
              note: payload.new.note || '',
              createdAt: payload.new.created_at || null,
            }
            setAllJobPayments((current) =>
              current.some((item) => item.id === incoming.id)
                ? current.map((item) => item.id === incoming.id ? incoming : item)
                : [...current, incoming]
            )
          }
        }
      )
      .subscribe()

    const unsubscribeSettlements = subscribeToPartnerSettlements((event) => {
      const { type, payload } = event || {}
      if (type === 'settlement') {
        if (payload.eventType === 'DELETE' && payload.old?.id) {
          setPartnerSettlements((current) => current.filter((item) => item.id !== payload.old.id))
        } else if (payload.new?.id) {
          const row = payload.new
          const incoming = {
            id: row.id,
            month: row.month,
            profit: Number(row.profit || 0),
            lukaszShare: Number(row.lukasz_share || 0),
            pawelShare: Number(row.pawel_share || 0),
            lukaszPaid: Number(row.lukasz_paid || 0),
            pawelPaid: Number(row.pawel_paid || 0),
            closed: Boolean(row.closed),
            closedAt: row.closed_at || null,
            note: row.note || '',
          }
          setPartnerSettlements((current) =>
            current.some((item) => item.id === incoming.id)
              ? current.map((item) => item.id === incoming.id ? incoming : item)
              : [...current, incoming]
          )
        }
      }

      if (type === 'transfer') {
        if (payload.eventType === 'DELETE' && payload.old?.id) {
          setPartnerTransfers((current) => current.filter((item) => item.id !== payload.old.id))
        } else if (payload.new?.id) {
          const row = payload.new
          const incoming = {
            id: row.id,
            settlementId: row.settlement_id || null,
            transferDate: row.transfer_date,
            fromPerson: row.from_person,
            toPerson: row.to_person,
            amount: Number(row.amount || 0),
            note: row.note || '',
          }
          setPartnerTransfers((current) =>
            current.some((item) => item.id === incoming.id)
              ? current.map((item) => item.id === incoming.id ? incoming : item)
              : [...current, incoming]
          )
        }
      }

      if (type === 'profitDistribution') {
        if (payload.eventType === 'DELETE' && payload.old?.id) {
          setProfitDistributions((current) => current.filter((item) => item.id !== payload.old.id))
        } else if (payload.new?.id) {
          const row = payload.new
          const incoming = {
            id: row.id,
            distributionDate: row.distribution_date,
            receivedNet: Number(row.received_net || 0),
            costsNet: Number(row.costs_net || 0),
            profit: Number(row.profit || 0),
            lukaszShare: Number(row.lukasz_share || 0),
            pawelShare: Number(row.pawel_share || 0),
            paymentIds: Array.isArray(row.payment_ids) ? row.payment_ids.map(String) : [],
            costIds: Array.isArray(row.cost_ids) ? row.cost_ids.map(String) : [],
            note: row.note || '',
            createdAt: row.created_at || null,
            status: row.status || 'active',
            reversedAt: row.reversed_at || null,
            reversalReason: row.reversal_reason || '',
          }
          setProfitDistributions((current) =>
            current.some((item) => item.id === incoming.id)
              ? current.map((item) => item.id === incoming.id ? incoming : item)
              : [...current, incoming]
          )
        }
      }
    })

    return () => {
      cancelled = true
      supabase.removeChannel(unsubscribePayments)
      unsubscribeSettlements()
    }
  }, [dataAccessReady])

  const [showForm, setShowForm] = useState(false)
  const [costSaving, setCostSaving] = useState(false)
  const costSavingRef = useRef(false)
  const [costFormError, setCostFormError] = useState('')
  const [costFieldErrors, setCostFieldErrors] = useState({})
  const [costToast, setCostToast] = useState(false)
  const [showMonthPicker, setShowMonthPicker] = useState(false)
  const [showHistory, setShowHistory] = useState(false)

  const [editingCostId, setEditingCostId] = useState(null)

  const [editCost, setEditCost] = useState({
    category: 'ZUS',
    amount: '',
    paidBy: partnerOne,
    description: '',
    date: getTodayString(),
  })

  const [newCost, setNewCost] = useState({
    category: '',
    amount: '',
    amountBasis: 'brutto',
    vatRate: '23',
    paidBy: partnerOne,
    description: '',
    date: getTodayString(),
  })

  const changeMonth = (direction) => {
    const [year, month] = selectedMonthKey.split('-').map(Number)
    const date = new Date(year, month - 1 + direction, 1)
    const nextKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    setSelectedMonthKey(nextKey)
  }

  useEffect(() => {
    const handlePopState = () => {
      setShowForm(false)
      setEditingCostId(null)
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const [selectedYear, selectedMonthNumber] = selectedMonthKey.split('-').map(Number)
  const monthName = new Intl.DateTimeFormat('pl-PL', {
    month: 'long',
  }).format(new Date(selectedYear, selectedMonthNumber - 1, 1))
  const monthTitle = `${monthName.charAt(0).toUpperCase()}${monthName.slice(1)} ${selectedYear}`

  const completedJobsThisMonth = jobs.filter(
    (job) =>
      job.completed === true &&
      job.completedAt &&
      job.completedAt.startsWith(selectedMonthKey)
  )

  const monthPayments = allJobPayments.filter(
    (payment) =>
      payment.paidAt &&
      payment.paidAt.startsWith(selectedMonthKey)
  )

  const jobsWithPaymentHistory = new Set(
    allJobPayments.map((payment) => String(payment.jobId))
  )

  const legacyCompletedJobsThisMonth = completedJobsThisMonth.filter(
    (job) => !jobsWithPaymentHistory.has(String(job.id))
  )

  const revenue =
    monthPayments.reduce(
      (sum, payment) => sum + Number(payment.amount || 0),
      0
    ) +
    legacyCompletedJobsThisMonth.reduce(
      (sum, job) => sum + calculateTotal(job),
      0
    )

  // Dla otrzymanych płatności netto wyliczamy z powiązanej faktury.
  // Brutto pozostaje faktycznie otrzymaną kwotą. Dla starszych wpisów,
  // które nie mają danych VAT, netto = brutto, aby nie wymyślać stawki VAT.
  const getReceivedNetAmount = (payment) => {
    const amount = Math.max(0, Number(payment.amount || 0))
    const invoice = payment.invoiceId
      ? invoices.find((item) => String(item.id) === String(payment.invoiceId))
      : null

    const resolveNet = (candidate) => {
      if (!candidate) return null

      const gross = Math.max(0, Number(candidate.grossAmount || 0))
      const net = Math.max(0, Number(candidate.netAmount || 0))
      // Status rozliczenia VAT nie zmienia charakteru wpłaty od klienta:
      // wpłata nadal jest brutto. Do podziału wspólników zawsze trafia
      // wyłącznie jej część netto, proporcjonalna do wartości faktury.
      // Limit do netto faktury chroni przed zawyżeniem przy nadpłacie.
      if (gross > 0 && net >= 0) {
        return Math.min(net, amount * (net / gross))
      }

      return amount
    }

    const directNet = resolveNet(invoice)
    if (directNet !== null) return directNet

    const jobInvoices = invoices.filter(
      (item) => String(item.jobId || '') === String(payment.jobId || '')
    )
    if (jobInvoices.length === 1) {
      const jobNet = resolveNet(jobInvoices[0])
      if (jobNet !== null) return jobNet
    }

    return amount
  }

  const monthRevenueGross = revenue
  const monthRevenueNet =
    monthPayments.reduce(
      (sum, payment) => sum + getReceivedNetAmount(payment),
      0
    ) +
    legacyCompletedJobsThisMonth.reduce(
      (sum, job) => sum + calculateTotal(job),
      0
    )

  const monthCosts = costs.filter(
    (cost) =>
      cost.month &&
      cost.month.startsWith(selectedMonthKey) &&
      cost.type !== 'revenue'
  )

  const totalCosts = monthCosts.reduce(
    (sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0),
    0
  )

  const previousCosts = costs
    .filter(
      (cost) =>
        cost.type !== 'revenue' &&
        cost.month &&
        cost.month < selectedMonthKey + '-01'
    )
    .sort((a, b) => String(b.month || '').localeCompare(String(a.month || '')))

  const previousCostsTotal = previousCosts.reduce(
    (sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0),
    0
  )

  const profit = monthRevenueNet - totalCosts
  const share = hasPartnerSettlement ? profit / 2 : 0

  // Roczne podsumowanie dla aktualnie wybranego roku.
  const yearPrefix = `${selectedYear}-`

  const completedJobsThisYear = jobs.filter(
    (job) =>
      job.completed === true &&
      job.completedAt &&
      job.completedAt.startsWith(yearPrefix)
  )

  const yearPayments = allJobPayments.filter(
    (payment) =>
      payment.paidAt &&
      payment.paidAt.startsWith(yearPrefix)
  )

  const jobsWithAnyPaymentHistoryThisYear = new Set(
    allJobPayments.map((payment) => String(payment.jobId))
  )

  const legacyCompletedJobsThisYear = completedJobsThisYear.filter(
    (job) => !jobsWithAnyPaymentHistoryThisYear.has(String(job.id))
  )

  const yearRevenue =
    yearPayments.reduce(
      (sum, payment) => sum + Number(payment.amount || 0),
      0
    ) +
    legacyCompletedJobsThisYear.reduce(
      (sum, job) => sum + calculateTotal(job),
      0
    )

  const yearCostsList = costs.filter(
    (cost) =>
      cost.month &&
      cost.month.startsWith(yearPrefix) &&
      cost.type !== 'revenue'
  )

  const yearCosts = yearCostsList.reduce(
    (sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0),
    0
  )

  const yearRevenueNet =
    yearPayments.reduce((sum, payment) => sum + getReceivedNetAmount(payment), 0) +
    legacyCompletedJobsThisYear.reduce((sum, job) => sum + calculateTotal(job), 0)

  const yearProfit = yearRevenueNet - yearCosts
  // Roczny zysk dzielony po równo między dwóch wspólników.
  const yearProfitRounded = Math.round((yearProfit + Number.EPSILON) * 100) / 100
  const yearPartnerOneShare = Math.round((yearProfitRounded / 2 + Number.EPSILON) * 100) / 100
  const yearPartnerTwoShare = Math.round((yearProfitRounded - yearPartnerOneShare + Number.EPSILON) * 100) / 100

  // Średnia miesięczna od pierwszej wystawionej faktury — skumulowany wynik od początku.
  const firstInvoiceDate = invoices.map((invoice) => invoice.issueDate).filter((date) => /^\d{4}-\d{2}-\d{2}/.test(String(date || ''))).sort((a, b) => String(a).localeCompare(String(b)))[0] || null
  const firstInvoiceMonth = firstInvoiceDate ? new Date(String(firstInvoiceDate).slice(0, 7) + '-01T00:00:00') : null
  const currentAverageMonth = new Date(today.getFullYear(), today.getMonth(), 1)
  const monthsSinceFirstInvoice = firstInvoiceMonth ? Math.max(1, (currentAverageMonth.getFullYear() - firstInvoiceMonth.getFullYear()) * 12 + currentAverageMonth.getMonth() - firstInvoiceMonth.getMonth() + 1) : 1
  const jobsWithAnyPaymentHistory = new Set(allJobPayments.map((payment) => String(payment.jobId)))
  const legacyCompletedJobsAllTime = jobs.filter((job) => job.completed === true && !jobsWithAnyPaymentHistory.has(String(job.id)))
  const lifetimeRevenueNet = allJobPayments.reduce((sum, payment) => sum + getReceivedNetAmount(payment), 0) + legacyCompletedJobsAllTime.reduce((sum, job) => sum + calculateTotal(job), 0)
  const lifetimeCosts = costs.filter((cost) => cost.type !== 'revenue').reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)
  const lifetimeProfit = lifetimeRevenueNet - lifetimeCosts
  const lifetimePartnerOneMonthlyAverage = lifetimeProfit / 2 / monthsSinceFirstInvoice
  const lifetimePartnerTwoMonthlyAverage = (lifetimeProfit - lifetimeProfit / 2) / monthsSinceFirstInvoice

  const formatCount = (count, one, few, many = few) => {
    const value = Math.abs(Number(count) || 0)
    const mod10 = value % 10
    const mod100 = value % 100
    if (value === 1) return one
    if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
      return few
    }
    return many
  }


  /*
   * FINANSE — PROSTA LOGIKA ROZLICZENIA
   *
   * 1. Przychód = faktycznie otrzymane pieniądze.
   * 2. Przychód dzielimy 50/50 — niezależnie od tego, kto zapłacił koszt.
   * 3. Koszty są osobno. Różnica w kosztach między wspólnikami tworzy saldo,
   *    które automatycznie przechodzi na kolejne miesiące.
   * 4. Oddanie pieniędzy zapisujemy jako transfer. Przy pełnym rozliczeniu
   *    aplikacja sama wylicza kwotę — użytkownik tylko potwierdza.
   */

  const partnerOneCosts = monthCosts
    .filter((cost) => cost.paidBy === partnerOne)
    .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)

  const partnerTwoCosts = monthCosts
    .filter((cost) => cost.paidBy === partnerTwo)
    .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)

  // Każdy z dwóch rozliczanych wspólników ponosi połowę każdego kosztu.
  const currentCostBalance = (partnerOneCosts - partnerTwoCosts) / 2

  const selectedMonthEnd = `${selectedMonthKey}-31`

  const costsThroughSelectedMonth = costs.filter(
    (cost) =>
      cost.month &&
      cost.month.startsWith('20') &&
      cost.month <= selectedMonthEnd &&
      cost.type !== 'revenue'
  )

  const activeProfitDistributions = profitDistributions.filter((item) => item.status !== 'reversed')

  // Koszt przestaje być długiem między wspólnikami dopiero wtedy,
  // gdy został faktycznie uwzględniony w zapisanym podziale pieniędzy.
  // Dzięki temu wrześniowy koszt może przejść do październikowej wpłaty,
  // a po jej podziale nie wraca drugi raz jako saldo do oddania.
  const settledCostIdsForBalance = new Set(
    activeProfitDistributions.flatMap((item) => item.costIds || []).map(String)
  )

  const unsettledCostsThroughSelectedMonth = costsThroughSelectedMonth.filter(
    (cost) => !settledCostIdsForBalance.has(String(cost.id))
  )

  const historicalCostBalance = unsettledCostsThroughSelectedMonth.reduce(
    (sum, cost) => {
      const amount = Number(cost.netAmount ?? cost.amount ?? 0)
      if (cost.paidBy === partnerOne) return sum + amount / 2
      if (cost.paidBy === partnerTwo) return sum - amount / 2
      return sum
    },
    0
  )

  const transfersThroughSelectedMonth = partnerTransfers
    .filter(
      (item) =>
        item.transferDate &&
        item.transferDate <= selectedMonthEnd
    )
    .reduce(
      (sum, item) => {
        const amount = Number(item.amount || 0)

        if (item.fromPerson === partnerTwo && item.toPerson === partnerOne) {
          return sum - amount
        }

        if (item.fromPerson === partnerOne && item.toPerson === partnerTwo) {
          return sum + amount
        }

        return sum
      },
      0
    )

  const partnerCostBalance = historicalCostBalance + transfersThroughSelectedMonth

  const balanceDirection =
    partnerCostBalance > 0.01
      ? partnerTwo + ' oddaje ' + partnerOne
      : partnerCostBalance < -0.01
        ? partnerOne + ' oddaje ' + partnerTwo
        : 'Brak salda między wspólnikami'

  const balanceAmount = Math.abs(partnerCostBalance)

  const previousCostBalance = unsettledCostsThroughSelectedMonth
    .filter((cost) => cost.month && cost.month < selectedMonthKey + '-01')
    .reduce(
      (sum, cost) => {
        const amount = Number(cost.netAmount ?? cost.amount ?? 0)
        if (cost.paidBy === partnerOne) return sum + amount / 2
        if (cost.paidBy === partnerTwo) return sum - amount / 2
        return sum
      },
      0
    ) + partnerTransfers
      .filter(
        (item) =>
          item.transferDate &&
          item.transferDate < selectedMonthKey + '-01'
      )
      .reduce(
        (sum, item) => {
          const amount = Number(item.amount || 0)
          if (item.fromPerson === partnerTwo && item.toPerson === partnerOne) return sum - amount
          if (item.fromPerson === partnerOne && item.toPerson === partnerTwo) return sum + amount
          return sum
        },
        0
      )

  /*
   * NALEŻNOŚCI — faktury są źródłem prawdy dla wystawionych dokumentów.
   *
   * Dla faktur powiązanych z realizacją wpłaty nadal pozostają w job_payments
   * (to księga faktycznie otrzymanej gotówki), a kwota faktury i termin
   * pochodzą z public.invoices. Jeżeli na jednej realizacji istnieje więcej
   * niż jedna faktura, wpłaty z poziomu realizacje rozdzielamy chronologicznie
   * między faktury, żeby nie policzyć tej samej wpłaty kilka razy.
   *
   * Stare realizacje bez rekordu invoices zachowują dotychczasowy fallback
   * oparty o legacy payment_due_date / invoice_amount.
   */
  const invoicesByJob = new Map()
  invoices.forEach((invoice) => {
    if (!invoice.jobId) return
    const key = String(invoice.jobId)
    const current = invoicesByJob.get(key) || []
    current.push(invoice)
    invoicesByJob.set(key, current)
  })

  const allocatedPaymentsByInvoice = new Map()

  invoices.forEach((invoice) => {
    const assignedPaid = allJobPayments
      .filter((payment) => String(payment.invoiceId || '') === String(invoice.id))
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
    allocatedPaymentsByInvoice.set(String(invoice.id), Math.max(0, assignedPaid))
  })

  invoicesByJob.forEach((jobInvoices, jobId) => {
    const unassignedPayments = allJobPayments
      .filter((payment) =>
        String(payment.jobId) === String(jobId) &&
        !payment.invoiceId
      )
      .sort((a, b) => String(a.paidAt || '').localeCompare(String(b.paidAt || '')))

    let remainingPayments = unassignedPayments.reduce(
      (sum, payment) => sum + Number(payment.amount || 0),
      0
    )

    const sortedInvoices = [...jobInvoices].sort((a, b) => {
      const dateCompare = String(a.issueDate || '').localeCompare(String(b.issueDate || ''))
      if (dateCompare !== 0) return dateCompare
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
    })

    sortedInvoices.forEach((invoice) => {
      const gross = Math.max(0, Number(invoice.grossAmount || 0))
      const alreadyAssigned = Math.min(
        gross,
        Math.max(0, Number(allocatedPaymentsByInvoice.get(String(invoice.id)) || 0))
      )
      const available = Math.max(0, gross - alreadyAssigned)
      const legacyAllocated = Math.min(available, Math.max(0, remainingPayments))
      allocatedPaymentsByInvoice.set(
        String(invoice.id),
        alreadyAssigned + legacyAllocated
      )
      remainingPayments = Math.max(0, remainingPayments - legacyAllocated)
    })
  })

  const invoiceReceivables = invoices
    .filter((invoice) => invoice.status !== 'Anulowana')
    .map((invoice) => {
      const gross = Math.max(0, Number(invoice.grossAmount || 0))
      const net = Math.max(0, Number(invoice.netAmount || 0))
      const vat = Math.max(0, Number(invoice.vatAmount || (gross - net)))
      const customerPaid = invoice.jobId
        ? getInvoiceCustomerPaidAmount(
          gross,
          allocatedPaymentsByInvoice.get(String(invoice.id)),
          invoice.paidAmount
        )
        : Math.min(gross, Math.max(0, Number(invoice.paidAmount || 0)))

      // VAT rozliczony wcześniej nie jest wpłatą klienta, ale zmniejsza
      // kwotę, która nadal pozostaje do zapłaty z faktury.
      // Pozostałe netto i VAT zachowują proporcję wynikającą z faktury.
      const vatSettled = Math.min(
        vat,
        Math.max(0, Number(invoice.vatSettledAmount || 0))
      )

      const paid = Math.min(gross, customerPaid + vatSettled)
      const remaining = Math.max(0, gross - paid)
      const remainingNet = gross > 0
        ? remaining * (net / gross)
        : 0
      const remainingVat = gross > 0
        ? remaining * (vat / gross)
        : 0
      const dueDate = invoice.dueDate || null
      const invoiceIssued = Boolean(invoice.issueDate) && invoice.status !== 'Do wystawienia'
      const isOverdue = invoiceIssued && remaining > 0.01 && dueDate && dueDate < getTodayString()
      const job = invoice.jobId
        ? jobs.find((item) => String(item.id) === String(invoice.jobId))
        : null
      const client = clients.find((item) => String(item.id) === String(invoice.clientId))
      return {
        id: `invoice-${invoice.id}`,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber || 'Bez numeru',
        job: job || {
          id: `invoice-${invoice.id}`,
          name: invoice.invoiceNumber || 'Faktura',
          location: '',
        },
        invoiceValue: gross,
        paid,
        remaining,
        remainingNet,
        remainingVat,
        dueDate,
        invoiceIssued,
        isOverdue,
        clientName: client?.shortName || client?.name || 'Bez przypisanego klienta',
      }
    })
    .filter((item) => item.invoiceIssued && item.remaining > 0.01)

  const legacyReceivables = jobs
    .filter((job) => !invoicesByJob.has(String(job.id)))
    .map((job) => {
      const jobValue = calculateTotal(job)
      const invoiceValue = Number(job.invoiceAmount || 0) || jobValue
      const paid = allJobPayments
        .filter((payment) => payment.jobId === job.id)
        .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)
      const remaining = Math.max(0, invoiceValue - paid)
      const remainingNet = remaining
      const remainingVat = 0
      const dueDate = job.paymentDueDate || null
      const invoiceIssued = Boolean(dueDate)
      const isOverdue = invoiceIssued && remaining > 0 && dueDate < getTodayString()
      const client = clients.find((item) => String(item.id) === String(job.clientId))
      return {
        id: `legacy-job-${job.id}`,
        invoiceId: null,
        invoiceNumber: job.invoiceNumber || 'Faktura legacy',
        job,
        invoiceValue,
        paid,
        remaining,
        remainingNet,
        remainingVat,
        dueDate,
        invoiceIssued,
        isOverdue,
        clientName: client?.shortName || client?.name || 'Bez przypisanego klienta',
      }
    })
    .filter((item) => item.invoiceIssued && item.remaining > 0.01)

  const receivables = [...invoiceReceivables, ...legacyReceivables]
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1
      if (!a.dueDate) return 1
      if (!b.dueDate) return -1
      return a.dueDate.localeCompare(b.dueDate)
    })

  const totalReceivables = receivables.reduce((sum, item) => sum + item.remaining, 0)
  const totalReceivablesNet = receivables.reduce((sum, item) => sum + Number(item.remainingNet || 0), 0)
  const totalReceivablesVat = receivables.reduce((sum, item) => sum + Number(item.remainingVat || 0), 0)
  const overdueReceivables = receivables.filter((item) => item.isOverdue).reduce((sum, item) => sum + item.remaining, 0)

  const invoicesToIssue = invoices.filter((invoice) => invoice.status === 'Do wystawienia').length
  const partiallyPaidReceivables = receivables.filter((item) => item.paid > 0.01 && item.remaining > 0.01).length

  const distributedPaymentIds = new Set(
    activeProfitDistributions.flatMap((item) => item.paymentIds || []).map(String)
  )
  const distributedCostIds = new Set(
    activeProfitDistributions.flatMap((item) => item.costIds || []).map(String)
  )

  const latestSavedDistribution = [...activeProfitDistributions]
    .filter((item) => Number(item.receivedNet || 0) > 0.01 || Number(item.profit || 0) > 0.01)
    .sort((a, b) => String(b.distributionDate || '').localeCompare(String(a.distributionDate || '')))[0] || null

  // Gorny panel raportu dotyczy aktualnej puli do podzialu. Nie podstawiaj
  // automatycznie ostatniego zapisanego rozliczenia, bo przy nowej wplacie
  // przycisk PDF moglby wygenerowac raport ze starej faktury.
  const activeReportDistribution = reportDistribution

  async function createPdfFileFromJpeg(jpegBlob, width, height) {
    const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer())
    const pageWidth = 595
    const pageHeight = 842
    const encoder = new TextEncoder()
    const chunks = []
    let offset = 0
    const offsets = []

    const pushText = (value) => {
      const bytes = encoder.encode(value)
      chunks.push(bytes)
      offset += bytes.length
    }

    const pushBytes = (bytes) => {
      chunks.push(bytes)
      offset += bytes.length
    }

    pushText('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')

    offsets[1] = offset
    pushText('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n')

    offsets[2] = offset
    pushText('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n')

    offsets[3] = offset
    pushText(
      '3 0 obj\n' +
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageWidth + ' ' + pageHeight + '] ' +
      '/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\n' +
      'endobj\n'
    )

    offsets[4] = offset
    pushText(
      '4 0 obj\n' +
      '<< /Type /XObject /Subtype /Image /Width ' + width +
      ' /Height ' + height +
      ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpegBytes.length + ' >>\n' +
      'stream\n'
    )
    pushBytes(jpegBytes)
    pushText('\nendstream\nendobj\n')

    const content = 'q\n' + pageWidth + ' 0 0 ' + pageHeight + ' 0 0 cm\n/Im0 Do\nQ\n'
    const contentBytes = encoder.encode(content)

    offsets[5] = offset
    pushText('5 0 obj\n<< /Length ' + contentBytes.length + ' >>\nstream\n')
    pushBytes(contentBytes)
    pushText('endstream\nendobj\n')

    const xrefOffset = offset
    pushText('xref\n0 6\n')
    pushText('0000000000 65535 f \n')
    for (let index = 1; index <= 5; index += 1) {
      pushText(String(offsets[index]).padStart(10, '0') + ' 00000 n \n')
    }
    pushText(
      'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' +
      xrefOffset + '\n%%EOF'
    )

    const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    const pdfBytes = new Uint8Array(totalLength)
    let position = 0
    for (const chunk of chunks) {
      pdfBytes.set(chunk, position)
      position += chunk.length
    }

    return new File(
      [pdfBytes],
      'rozliczenie-wspolnikow.pdf',
      { type: 'application/pdf' }
    )
  }


  // Do kolejnego podziału trafiają wyłącznie nowe, jeszcze nierozliczone
  // wpłaty i koszty. Dzięki temu ten sam koszt nie zostanie rozliczony drugi raz.
  const unallocatedPayments = allJobPayments.filter(
    (payment) => !distributedPaymentIds.has(String(payment.id))
  )
  const unallocatedCosts = costs.filter(
    (cost) => cost.type !== 'revenue' && !distributedCostIds.has(String(cost.id))
  )

  const unallocatedReceivedNet = unallocatedPayments.reduce(
    (sum, payment) => sum + getReceivedNetAmount(payment),
    0
  )
  const unallocatedCostsNet = unallocatedCosts.reduce(
    (sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0),
    0
  )

  // Każdy uwzględniony koszt obciąża wspólny wynik po połowie,
  // niezależnie od tego, który wspólnik zapłacił. Rozliczamy całe pozycje
  // kosztowe mieszczące się w bieżącej puli wpływów; pozostałe zostają
  // nierozliczone i przejdą do kolejnego podziału, bez duplikowania.
  const costsInStableOrder = [...unallocatedCosts].sort((a, b) => {
    const dateA = String(a.date ?? a.month ?? '')
    const dateB = String(b.date ?? b.month ?? '')
    return dateA.localeCompare(dateB) || String(a.id).localeCompare(String(b.id))
  })

  const costsForCurrentDistribution = []
  let remainingReceiptBudget = Math.max(0, unallocatedReceivedNet)

  for (const cost of costsInStableOrder) {
    const costNet = Math.max(0, Number(cost.netAmount ?? cost.amount ?? 0))
    if (costNet <= remainingReceiptBudget + 0.01) {
      costsForCurrentDistribution.push(cost)
      remainingReceiptBudget = Math.max(0, remainingReceiptBudget - costNet)
    }
  }

  const costsRemainUnallocated =
    costsForCurrentDistribution.length < unallocatedCosts.length

  const costsForCurrentDistributionNet = costsForCurrentDistribution.reduce(
    (sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0),
    0
  )

  const costsRemainingAfterDistributionNet = Math.max(
    0,
    Math.round((unallocatedCostsNet - costsForCurrentDistributionNet + Number.EPSILON) * 100) / 100
  )

  const partnerOneCostsForCurrentDistribution = costsForCurrentDistribution
    .filter((cost) => cost.paidBy === partnerOne)
    .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)

  const partnerTwoCostsForCurrentDistribution = costsForCurrentDistribution
    .filter((cost) => cost.paidBy === partnerTwo)
    .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)

  // Koszty nie pomniejszają przelewu. Korygują wyłącznie bazowe 50/50.
  const unallocatedCostBalance =
    (partnerOneCostsForCurrentDistribution - partnerTwoCostsForCurrentDistribution) / 2

  // Bazą jest pełna otrzymana kwota.
  const splitTotal = unallocatedReceivedNet
  const splitAmount = unallocatedReceivedNet / 2
  const partnerOneSplitAmount =
    Math.round((splitAmount + unallocatedCostBalance) * 100) / 100
  const partnerTwoSplitAmount =
    Math.round((unallocatedReceivedNet - partnerOneSplitAmount) * 100) / 100

  // Spływ płatności liczymy w tej samej bazie co należności:
  // netto. Dzięki temu wpłata brutto nie może sztucznie zawyżyć wskaźnika
  // ponad wartość netto faktury.
  const totalPaidNetFromInvoices = invoices.reduce((sum, invoice) => {
    if (invoice.status === 'Anulowana' || invoice.status === 'Do wystawienia') {
      return sum
    }

    const net = Math.max(0, Number(invoice.netAmount || 0))
    const paid = invoice.jobId
      ? getInvoiceCustomerPaidAmount(
        invoice.grossAmount,
        allocatedPaymentsByInvoice.get(String(invoice.id)),
        invoice.paidAmount
      )
      : Number(invoice.paidAmount || 0)

    return sum + Math.min(net, Math.max(0, paid))
  }, 0)

  const legacyPaidNet = jobs
    .filter((job) => !invoicesByJob.has(String(job.id)))
    .reduce((sum, job) => {
      const invoiceValue = Math.max(
        0,
        Number(job.invoiceAmount || 0) || calculateTotal(job)
      )
      const paid = allJobPayments
        .filter((payment) => String(payment.jobId) === String(job.id))
        .reduce((paymentSum, payment) => paymentSum + Number(payment.amount || 0), 0)

      return sum + Math.min(invoiceValue, Math.max(0, paid))
    }, 0)

  const totalPaidNet = totalPaidNetFromInvoices + legacyPaidNet
  const totalPaymentExpected = totalPaidNet + totalReceivables

  const paymentCollectionPercent = totalPaymentExpected > 0
    ? Math.min(
        100,
        Math.max(
          0,
          (totalPaidNet / totalPaymentExpected) * 100
        )
      )
    : 0

  const monthAlerts = [
    overdueReceivables > 0
      ? {
          type: 'danger',
          icon: 'danger',
          title: 'Zaległe płatności',
          text: `Do odzyskania: ${formatMoney(overdueReceivables)}`,
          action: 'receivables',
        }
      : null,
    receivables.length > 0 && overdueReceivables <= 0
      ? {
          type: 'warning',
          icon: 'warning',
          title: 'Oczekujące płatności',
          text: `Do otrzymania: ${formatMoney(totalReceivables)}`,
          action: 'receivables',
        }
      : null,
    completedJobsThisMonth.length > 0 && monthPayments.length === 0
      ? {
          type: 'warning',
          icon: 'warning',
          title: 'Brak zaksięgowanych płatności',
          text: `${completedJobsThisMonth.length} zakończonych robót w tym miesiącu`,
          action: 'jobs',
        }
      : null,
    hasPartnerSettlement && Math.abs(partnerCostBalance) > 0.01
      ? {
          type: 'info',
          icon: 'info',
          title: 'Nierozliczone koszty wspólników',
          text: `${balanceDirection}: ${formatMoney(balanceAmount)}`,
          action: 'partner',
        }
      : null,
  ].filter(Boolean)

  const trendMonths = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(selectedYear, selectedMonthNumber - 1 - (5 - index), 1)
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    const label = new Intl.DateTimeFormat('pl-PL', { month: 'short' })
      .format(date)
      .replace('.', '')

    const trendPayments = allJobPayments
      .filter((payment) => payment.paidAt?.startsWith(key))
      .reduce((sum, payment) => sum + Number(payment.amount || 0), 0)

    const trendJobsWithPaymentHistory = new Set(
      allJobPayments.map((payment) => String(payment.jobId))
    )

    const trendLegacyCompletedJobs = jobs.filter(
      (job) =>
        job.completed === true &&
        job.completedAt?.startsWith(key) &&
        !trendJobsWithPaymentHistory.has(String(job.id))
    )

    const trendRevenue =
      trendPayments +
      trendLegacyCompletedJobs.reduce(
        (sum, job) => sum + calculateTotal(job),
        0
      )

    const monthCostValue = costs
      .filter((cost) => cost.month?.startsWith(key) && cost.type !== 'revenue')
      .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)

    return {
      key,
      label: label.charAt(0).toUpperCase() + label.slice(1),
      revenue: trendRevenue,
      costs: monthCostValue,
      profit: trendRevenue - monthCostValue,
    }
  })

  const trendMax = Math.max(
    1,
    ...trendMonths.flatMap((item) => [item.revenue, item.costs])
  )

  const hasTrendData = trendMonths.some((item) => item.revenue > 0 || item.costs > 0)

  const formatTrendValue = (value) => {
    const amount = Number(value || 0)
    if (amount >= 1000000) return formatDisplayNumber(amount / 1000000, { maximumFractionDigits: 1 }) + ' mln'
    if (amount >= 1000) return formatDisplayNumber(amount / 1000, { maximumFractionDigits: 1 }) + ' tys.'
    return formatDisplayNumber(amount, { maximumFractionDigits: 0 }) + ' zł'
  }

  const recordPartnerTransfer = async (amount) => {
    if (settlementSavingRef.current) return
    const safeAmount = Number(amount || 0)

    if (!safeAmount || safeAmount <= 0 || Math.abs(partnerCostBalance) <= 0.01) {
      return
    }

    if (selectedMonthKey !== currentMonthKey) {
      await showCustomAlert(
        'Rozliczenie pieniędzy między wspólnikami zapisujemy w bieżącym miesiącu. Przejdź do bieżącego miesiąca i zatwierdź rozliczenie.'
      )
      return
    }

    const fromPerson = partnerCostBalance > 0 ? partnerTwo : partnerOne
    const toPerson = partnerCostBalance > 0 ? partnerOne : partnerTwo

    if (safeAmount > Math.abs(partnerCostBalance) + 0.01) {
      await showCustomAlert(
        `Kwota nie może być większa niż aktualne saldo: ${formatMoney(Math.abs(partnerCostBalance))}.`
      )
      return
    }

    settlementSavingRef.current = true
    let savedDistribution = null
    try {
      setSettlementSaving(true)

      const isFullSettlement = safeAmount >= Math.abs(partnerCostBalance) - 0.01

      // Przy pełnym rozliczeniu salda archiwizujemy również całą bieżącą
      // nierozliczoną wpłatę — dokładnie tym samym mechanizmem co przycisk
      // „Podziel”. Częściowa spłata pozostaje wyłącznie transferem salda.
      if (isFullSettlement && unallocatedPayments.length > 0 && splitTotal > 0.01) {
        const currentProfit = Math.round(
          (unallocatedReceivedNet - costsForCurrentDistributionNet + Number.EPSILON) * 100
        ) / 100

        savedDistribution = await createProfitDistribution({
          distributionDate: getTodayString(),
          receivedNet: unallocatedReceivedNet,
          costsNet: costsForCurrentDistributionNet,
          profit: currentProfit,
          lukaszShare: partnerOneSplitAmount,
          pawelShare: partnerTwoSplitAmount,
          paymentIds: unallocatedPayments.map((payment) => payment.id),
          costIds: costsForCurrentDistribution.map((cost) => cost.id),
          note: 'Podział wpływów 50/50 z korektą kosztów opłaconych przez wspólników — zapisany przy rozliczeniu salda',
        })

        setProfitDistributions((current) =>
          current.some((item) => item.id === savedDistribution.id)
            ? current.map((item) => item.id === savedDistribution.id ? savedDistribution : item)
            : [savedDistribution, ...current]
        )
        setReportDistribution(savedDistribution)
      }

      try {
        const savedTransfer = await createPartnerTransfer({
          settlementId: null,
          transferDate: getTodayString(),
          fromPerson,
          toPerson,
          amount: safeAmount,
          note: isFullSettlement
            ? buildDistributionTransferNote(savedDistribution?.id)
            : 'Częściowe rozliczenie salda kosztów',
        })

        setPartnerTransfers((current) => [...current, savedTransfer])
      } catch (transferError) {
        // Jeśli zapis przelewu się nie powiedzie, nie zostawiamy samego
        // podziału bez potwierdzonego rozliczenia salda.
        if (savedDistribution?.id) {
          const reversed = await reverseProfitDistribution(
            savedDistribution.id,
            'Automatyczne wycofanie: nie udało się zapisać rozliczenia salda'
          )
          setProfitDistributions((current) =>
            current.map((item) => item.id === reversed.id ? reversed : item)
          )
          setReportDistribution(null)
        }
        throw transferError
      }

      await showCustomAlert(
        isFullSettlement
          ? savedDistribution
            ? `Zapisano cały podział ${formatMoney(savedDistribution.receivedNet)} oraz rozliczenie salda ${formatMoney(safeAmount)}. Raport jest w historii.`
            : `Saldo zostało rozliczone: ${formatMoney(safeAmount)}. Nie było nowych wpłat do archiwizacji.`
          : `Zapisano częściową spłatę: ${formatMoney(safeAmount)}.`
      )
    } catch (error) {
      console.error('Nie udało się zapisać rozliczenia salda:', error)
      await showCustomAlert('Nie udało się zapisać pełnego rozliczenia. Sprawdź historię przed ponowną próbą.')
    } finally {
      settlementSavingRef.current = false
      setSettlementSaving(false)
    }
  }

  const confirmFullPartnerSettlement = async () => {
    if (Math.abs(partnerCostBalance) <= 0.01) return

    const confirmed = await showCustomConfirm(
      `${balanceDirection} ${formatMoney(balanceAmount)}.\\n\\nCzy potwierdzasz, że pieniądze zostały oddane?`
    )

    if (!confirmed) return

    await recordPartnerTransfer(balanceAmount)
  }

  const confirmPartialPartnerSettlement = async () => {
    if (Math.abs(partnerCostBalance) <= 0.01) return

    const value = await showCustomPrompt(
      `Aktualne saldo: ${formatMoney(balanceAmount)}.\\n\\nPodaj kwotę częściowej spłaty.`,
      ''
    )

    if (value === null || value === '') return

    const amount = parseDecimal(value)

    if (!amount || amount <= 0) {
      await showCustomAlert('Podaj prawidłową kwotę.')
      return
    }

    await recordPartnerTransfer(amount)
  }

  const buildDistributionReport = (distribution = null) => {
    const paymentIds = distribution?.id
      ? (distribution.paymentIds || [])
      : unallocatedPayments.map((payment) => payment.id)
    const costIds = distribution?.id
      ? (distribution.costIds || [])
      : costsForCurrentDistribution.map((cost) => cost.id)

    const paymentIdSet = new Set(paymentIds.map(String))
    const costIdSet = new Set(costIds.map(String))
    const payments = allJobPayments.filter((payment) => paymentIdSet.has(String(payment.id)))
    const reportCosts = costs.filter((cost) => costIdSet.has(String(cost.id)))

    const received = Number(distribution?.receivedNet ?? unallocatedReceivedNet ?? 0)
    const lukaszShare = Number(distribution?.lukaszShare ?? partnerOneSplitAmount ?? 0)
    const pawelShare = Number(distribution?.pawelShare ?? partnerTwoSplitAmount ?? 0)
    const costsTotal = Number(
      distribution?.costsNet ??
      reportCosts.reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)
    )
    // Wyliczaj zysk z kwot zapisanych w rozliczeniu. W starszych
    // rekordach pole distribution.profit może zawierać wpływ przed kosztami.
    const profitAfterCosts = Math.round((received - costsTotal + Number.EPSILON) * 100) / 100

    const paymentLines = payments
      .sort((a, b) => String(a.paidAt || '').localeCompare(String(b.paidAt || '')))
      .map((payment) => '• ' + formatDate(payment.paidAt) + ' — ' + formatMoney(payment.amount))

    const costLines = reportCosts
      .sort((a, b) => String(a.month || '').localeCompare(String(b.month || '')))
      .map((cost) =>
        '• ' +
        formatDate(cost.month) +
        ' — ' +
        (cost.category || 'Inne') +
        ' — ' +
        (cost.description || 'Bez opisu') +
        ' — ' +
        (cost.paidBy || '—') +
        ' — ' +
        formatMoney(cost.netAmount ?? cost.amount)
      )

    const reportDate = distribution?.distributionDate || getTodayString()

    const reportPartnerOneCosts = reportCosts
      .filter((cost) => cost.paidBy === partnerOne)
      .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)

    const reportPartnerTwoCosts = reportCosts
      .filter((cost) => cost.paidBy === partnerTwo)
      .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)

    // To jest faktyczne wyrównanie kosztów między wspólnikami.
    // Nie wolno go mylić z różnicą między końcowymi udziałami z wpłaty,
    // która jest dwa razy większa.
    const reportCostBalance =
      (reportPartnerOneCosts - reportPartnerTwoCosts) / 2

    const reportBalanceDirection =
      reportCostBalance > 0.01
        ? partnerTwo + ' oddaje ' + partnerOne
        : reportCostBalance < -0.01
          ? partnerOne + ' oddaje ' + partnerTwo
          : 'Brak dodatkowego wyrównania kosztów'

    const reportBalanceAmount = Math.abs(reportCostBalance)

    return [
      'ROZLICZENIE AEROINSTAL',
      'Data rozliczenia: ' + formatDate(reportDate),
      '',
      'WPŁATA',
      ...(paymentLines.length ? paymentLines : ['• Razem: ' + formatMoney(received)]),
      'Razem wpłata: ' + formatMoney(received),
      '',
      'KOSZTY',
      ...(costLines.length
        ? costLines
        : costsTotal > 0.01
          ? ['• Szczegóły kosztów nie są dostępne w zapisanej historii']
          : ['• Brak kosztów']),
      'Razem koszty: ' + formatMoney(costsTotal),
      'Zysk po kosztach: ' + formatMoney(profitAfterCosts),
      '',
      'KTO POKRYŁ KOSZTY',
      partnerOne + ': ' + formatMoney(reportPartnerOneCosts),
      partnerTwo + ': ' + formatMoney(reportPartnerTwoCosts),
      'Łącznie: ' + formatMoney(reportPartnerOneCosts + reportPartnerTwoCosts),
      '',
      'PODZIAŁ KOŃCOWY 50/50',
      'Do podziału z wpłaty: ' + formatMoney(received),
      partnerOne + ': ' + formatMoney(lukaszShare),
      partnerTwo + ': ' + formatMoney(pawelShare),
      '',
      reportBalanceAmount > 0.01
        ? reportBalanceDirection + ': ' + formatMoney(reportBalanceAmount)
        : 'Brak dodatkowego wyrównania kosztów',
    ].join('\n')
  }

  const copyDistributionSummary = async (distribution = null) => {
    const report = buildDistributionReport(distribution)
    try {
      await navigator.clipboard.writeText(report)
      await showCustomAlert('Podsumowanie skopiowano do schowka.')
    } catch (error) {
      console.error('Nie udało się skopiować podsumowania:', error)
      await showCustomAlert('Nie udało się skopiować podsumowania.')
    }
  }

  const shareDistributionReport = async (distribution = null) => {
    const report = buildDistributionReport(distribution)

    try {
      setReportBusy(true)

      if (navigator.share) {
        await navigator.share({
          title: 'Rozliczenie Aeroinstal',
          text: report,
        })
        return
      }

      await navigator.clipboard.writeText(report)
      await showCustomAlert('Raport skopiowano do schowka. Możesz wkleić go na Messengerze.')
    } catch (error) {
      if (error?.name === 'AbortError') return

      try {
        await navigator.clipboard.writeText(report)
        await showCustomAlert('Raport skopiowano do schowka. Możesz wkleić go na Messengerze.')
      } catch (clipboardError) {
        console.error('Nie udało się udostępnić raportu:', clipboardError)
        await showCustomAlert('Nie udało się przygotować raportu.')
      }
    } finally {
      setReportBusy(false)
    }
  }

  const getDistributionReportData = (distribution = null) => {
    const paymentIds = distribution?.id
      ? (distribution.paymentIds || [])
      : unallocatedPayments.map((payment) => payment.id)
    const costIds = distribution?.id
      ? (distribution.costIds || [])
      : costsForCurrentDistribution.map((cost) => cost.id)

    const paymentIdSet = new Set(paymentIds.map(String))
    const costIdSet = new Set(costIds.map(String))
    const payments = allJobPayments
      .filter((payment) => paymentIdSet.has(String(payment.id)))
      .sort((a, b) => String(a.paidAt || '').localeCompare(String(b.paidAt || '')))
    const reportCosts = costs
      .filter((cost) => costIdSet.has(String(cost.id)))
      .sort((a, b) => String(a.month || '').localeCompare(String(b.month || '')))

    const received = Number(distribution?.receivedNet ?? unallocatedReceivedNet ?? 0)
    const lukaszShare = Number(distribution?.lukaszShare ?? partnerOneSplitAmount ?? 0)
    const pawelShare = Number(distribution?.pawelShare ?? partnerTwoSplitAmount ?? 0)
    const costsTotal = Number(
      distribution?.costsNet ??
      reportCosts.reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)
    )
    // Raport HTML/drukowany musi liczyć zysk z wpływu i kosztów,
    // a nie ufać starszemu polu profit zapisanemu w rozliczeniu.
    const profitAfterCosts = Math.round((received - costsTotal + Number.EPSILON) * 100) / 100
    const lukaszCosts = reportCosts
      .filter((cost) => cost.paidBy === partnerOne)
      .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)
    const pawelCosts = reportCosts
      .filter((cost) => cost.paidBy === partnerTwo)
      .reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0)
    const costBalance = (lukaszCosts - pawelCosts) / 2
    const invoiceIds = [...new Set(payments.map((payment) => payment.invoiceId).filter(Boolean).map(String))]
    const relatedInvoices = invoices.filter((invoice) => invoiceIds.includes(String(invoice.id)))
    const invoiceNumbers = [...new Set(relatedInvoices.map((invoice) => invoice.invoiceNumber).filter(Boolean))]
    const paymentDates = payments.map((payment) => payment.paidAt).filter(Boolean).sort()
    const costDates = reportCosts.map((cost) => cost.month).filter(Boolean).sort()

    return {
      reportDate: distribution?.distributionDate || getTodayString(),
      generatedDate: getTodayString(),
      payments,
      reportCosts,
      received,
      costsTotal,
      profitAfterCosts,
      lukaszCosts,
      pawelCosts,
      lukaszShare,
      pawelShare,
      balance: Math.abs(costBalance),
      balanceDirection: costBalance > 0.01
        ? partnerTwo + ' oddaje ' + partnerOne
        : costBalance < -0.01
          ? partnerOne + ' oddaje ' + partnerTwo
          : 'Brak dodatkowego wyrównania kosztów',
      invoiceNumber: invoiceNumbers.length === 1 ? invoiceNumbers[0] : invoiceNumbers.length > 1 ? invoiceNumbers.join(', ') : '',
      paymentDateFrom: paymentDates[0] || '',
      paymentDateTo: paymentDates[paymentDates.length - 1] || '',
      costDateFrom: costDates[0] || '',
      costDateTo: costDates[costDates.length - 1] || '',
    }
  }

  function createDistributionPdf(distribution = null) {
    const data = getDistributionReportData(distribution)
    const pageWidth = 595
    const pageHeight = 842
    const margin = 42
    const contentWidth = pageWidth - margin * 2
    const objects = []
    const offsets = []
    // Standardowe fonty PDF WinAnsi nie obsługują polskich liter.
    // Transliterator zachowuje czytelny tekst zamiast wysyłać błędne bajty CP1250,
    // które w PDF-ie dawały m.in. „z³”. Walutę zapisujemy jednoznacznie jako PLN.
    const normalizePdfText = (value) => String(value ?? '')
      .replace(/zł/gi, 'PLN')
      .replace(/[ĄąĆćĘęŁłŃńÓóŚśŹźŻż]/g, (char) => ({
        'Ą': 'A', 'ą': 'a', 'Ć': 'C', 'ć': 'c', 'Ę': 'E', 'ę': 'e',
        'Ł': 'L', 'ł': 'l', 'Ń': 'N', 'ń': 'n', 'Ó': 'O', 'ó': 'o',
        'Ś': 'S', 'ś': 's', 'Ź': 'Z', 'ź': 'z', 'Ż': 'Z', 'ż': 'z'
      })[char])
      .replace(/[–—]/g, '-')
      .replace(/•/g, '|')
      .replace(/…/g, '...')
    const toWinAnsiHex = (value) => Array.from(normalizePdfText(value))
      .map((char) => {
        const code = char.charCodeAt(0)
        return (code <= 0xFF ? code : 0x3F).toString(16).padStart(2, '0')
      })
      .join('')

    const textAt = (x, y, size, value, font = 'F1', color = '0.07 0.10 0.20') =>
      'BT ' + x + ' ' + y + ' Td /' + font + ' ' + size + ' Tf ' + color + ' rg <' + toWinAnsiHex(value) + '> Tj ET'
    const textRight = (rightX, y, size, value, font = 'F1', color = '0.07 0.10 0.20') => {
      const printable = normalizePdfText(value)
      const estimatedWidth = Array.from(printable).reduce((width, char) =>
        width + size * (/[ il.,:|]/.test(char) ? 0.28 : /[MW@%]/.test(char) ? 0.82 : 0.54), 0)
      return textAt(Math.max(42, rightX - estimatedWidth), y, size, value, font, color)
    }
    const line = (x1, y1, x2, y2, color = '0.87 0.91 0.95', width = 0.7) =>
      color + ' RG ' + width + ' w ' + x1 + ' ' + y1 + ' m ' + x2 + ' ' + y2 + ' l S'
    const rect = (x, y, w, h, color = '0.92 0.96 0.99') =>
      color + ' rg ' + x + ' ' + y + ' ' + w + ' ' + h + ' re f'
    const money = (value) => formatMoney(value)

    // Dłuższa lista kosztów wymaga osobnych stron, aby podsumowanie
    // nie nachodziło na pozycje ani nie wypadało poza stronę A4.
    if (data.reportCosts.length > 5) {
      const pages = []
      const firstPage = [
        '1 1 1 rg 0 0 ' + pageWidth + ' ' + pageHeight + ' re f',
        textAt(margin, 792, 11, 'AEROINSTAL', 'F2', '0.03 0.50 0.82'),
        textAt(margin, 756, 24, 'Rozliczenie wspólników', 'F2'),
      ]
      const meta = [
        data.invoiceNumber ? 'Faktura: ' + data.invoiceNumber : '',
        data.paymentDateFrom ? 'Wpłata: ' + formatDate(data.paymentDateFrom) + (data.paymentDateTo && data.paymentDateTo !== data.paymentDateFrom ? '–' + formatDate(data.paymentDateTo) : '') : '',
        data.costDateFrom ? 'Koszty: ' + formatDate(data.costDateFrom) + (data.costDateTo && data.costDateTo !== data.costDateFrom ? '–' + formatDate(data.costDateTo) : '') : '',
        data.generatedDate ? 'Wygenerowano: ' + formatDate(data.generatedDate) : '',
      ].filter(Boolean).join('   •   ')
      firstPage.push(
        textAt(margin, 735, 8, meta, 'F1', '0.47 0.53 0.60'),
        line(margin, 716, pageWidth - margin, 716),
        textAt(margin, 687, 8, 'WPŁATA', 'F2', '0.03 0.56 0.89'),
        textAt(margin, 660, 24, money(data.received), 'F2'),
        textAt(pageWidth - margin - 112, 663, 8, 'Faktycznie otrzymane', 'F1', '0.47 0.53 0.60'),
        line(margin, 640, pageWidth - margin, 640),
        textAt(margin, 616, 8, 'KOSZTY', 'F2', '0.03 0.56 0.89'),
        textAt(margin, 598, 7, 'Data', 'F1', '0.47 0.53 0.60'),
        textAt(margin + 78, 598, 7, 'Opis', 'F1', '0.47 0.53 0.60'),
        textAt(pageWidth - margin - 125, 598, 7, 'Kto zapłacił', 'F1', '0.47 0.53 0.60'),
        textRight(pageWidth - margin, 598, 7, 'Kwota', 'F1', '0.47 0.53 0.60')
      )
      const addCostRows = (commands, rows, startY, rowHeight) => {
        rows.forEach((cost, index) => {
          const y = startY - index * rowHeight
          commands.push(
            textAt(margin, y, 8, formatDate(cost.month), 'F1', '0.39 0.45 0.52'),
            textAt(
            margin + 78,
            y,
            8,
            String(cost.description || cost.category || 'Inne').length > 42
              ? String(cost.description || cost.category || 'Inne').slice(0, 39) + '...'
              : (cost.description || cost.category || 'Inne'),
            'F1'
          ),
            textAt(pageWidth - margin - 125, y, 8, cost.paidBy || '—', 'F1', '0.39 0.45 0.52'),
            textRight(pageWidth - margin, y, 8, money(cost.netAmount ?? cost.amount), 'F2'),
            line(margin, y - 7, pageWidth - margin, y - 7, '0.91 0.93 0.95', 0.5)
          )
        })
      }
      addCostRows(firstPage, data.reportCosts.slice(0, 16), 580, 22)
      pages.push(firstPage)

      for (let offset = 16; offset < data.reportCosts.length; offset += 24) {
        const commands = [
          '1 1 1 rg 0 0 ' + pageWidth + ' ' + pageHeight + ' re f',
          textAt(margin, 792, 11, 'AEROINSTAL', 'F2', '0.03 0.50 0.82'),
          textAt(margin, 756, 20, 'Koszty — ciąg dalszy', 'F2'),
          textAt(margin, 728, 7, 'Data', 'F1', '0.47 0.53 0.60'),
          textAt(margin + 78, 728, 7, 'Opis', 'F1', '0.47 0.53 0.60'),
          textAt(pageWidth - margin - 125, 728, 7, 'Kto zapłacił', 'F1', '0.47 0.53 0.60'),
          textAt(pageWidth - margin - 8, 728, 7, 'Kwota', 'F1', '0.47 0.53 0.60'),
        ]
        addCostRows(commands, data.reportCosts.slice(offset, offset + 24), 706, 25)
        pages.push(commands)
      }

      const summary = [
        '1 1 1 rg 0 0 ' + pageWidth + ' ' + pageHeight + ' re f',
        textAt(margin, 792, 11, 'AEROINSTAL', 'F2', '0.03 0.50 0.82'),
        textAt(margin, 756, 24, 'Podsumowanie rozliczenia', 'F2'),
        textAt(margin, 722, 8, 'Data rozliczenia: ' + formatDate(data.reportDate), 'F1', '0.47 0.53 0.60'),
        line(margin, 704, pageWidth - margin, 704),
        textAt(margin, 675, 8, 'PODSUMOWANIE', 'F2', '0.03 0.56 0.89'),
        textAt(margin, 647, 9, 'Otrzymana wpłata', 'F1', '0.39 0.45 0.52'),
        textAt(pageWidth - margin - 130, 647, 12, money(data.received), 'F2'),
        textAt(margin, 620, 9, 'Razem koszty', 'F1', '0.39 0.45 0.52'),
        textAt(pageWidth - margin - 130, 620, 12, money(data.costsTotal), 'F2'),
        textAt(margin, 593, 9, 'Zysk po kosztach', 'F2', '0.03 0.50 0.82'),
        textAt(pageWidth - margin - 130, 593, 14, money(data.profitAfterCosts), 'F2', '0.03 0.50 0.82'),
        line(margin, 575, pageWidth - margin, 575),
        textAt(margin, 548, 8, 'KTO POKRYŁ KOSZTY', 'F2', '0.03 0.56 0.89'),
        rect(margin, 470, 245, 54, '0.97 0.98 0.99'),
        rect(margin + 263, 470, 248, 54, '0.97 0.98 0.99'),
        textAt(margin + 12, 504, 8, partnerOne, 'F1', '0.39 0.45 0.52'),
        textAt(margin + 12, 482, 12, money(data.lukaszCosts), 'F2'),
        textAt(margin + 275, 504, 8, partnerTwo, 'F1', '0.39 0.45 0.52'),
        textAt(margin + 275, 482, 12, money(data.pawelCosts), 'F2'),
        textAt(margin, 446, 8, 'Łącznie koszty: ' + money(data.costsTotal), 'F2', '0.47 0.53 0.60'),
        line(margin, 414, pageWidth - margin, 414),
        textAt(margin, 390, 8, 'DO WYPŁATY', 'F2', '0.03 0.56 0.89'),
        rect(margin, 340, contentWidth, 34, '0.92 0.96 0.99'),
        rect(margin, 292, contentWidth, 34, '0.92 0.96 0.99'),
        textAt(margin + 12, 353, 10, partnerOne, 'F2'),
        textRight(pageWidth - margin, 353, 12, money(data.lukaszShare), 'F2'),
        textAt(margin + 12, 305, 10, partnerTwo, 'F2'),
        textRight(pageWidth - margin, 305, 12, money(data.pawelShare), 'F2'),
      ]
      if (data.balance > 0.01) {
        summary.push(textAt(margin, 262, 9, data.balanceDirection + ': ' + money(data.balance), 'F2', '0.03 0.56 0.89'))
      }
      summary.push(
        textAt(margin, 218, 7, 'Podział bazowy 50/50 z korektą kosztów pokrytych przez wspólników.', 'F1', '0.47 0.53 0.60'),
        line(margin, 190, pageWidth - margin, 190),
        line(margin, 142, margin + 150, 142, '0.68 0.73 0.78', 0.7),
        line(pageWidth - margin - 150, 142, pageWidth - margin, 142, '0.68 0.73 0.78', 0.7),
        textAt(margin + 75, 128, 7, partnerOne, 'F1', '0.47 0.53 0.60'),
        textAt(pageWidth - margin - 75, 128, 7, partnerTwo, 'F1', '0.47 0.53 0.60'),
        textAt(margin, 36, 6, 'Wygenerowano w Aeroinstal', 'F1', '0.55 0.60 0.66')
      )
      pages.push(summary)

      const objectsText = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [' + pages.map((_, index) => (5 + index * 2) + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      ]
      pages.forEach((commands, index) => {
        const pageObject = 5 + index * 2
        const contentObject = pageObject + 1
        const content = commands.join('\n')
        objectsText.push(
          '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageWidth + ' ' + pageHeight + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + contentObject + ' 0 R >>',
          '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream'
        )
      })
      let pdf = '%PDF-1.4\n%AEROINSTAL\n'
      const offsets = []
      objectsText.forEach((object, index) => {
        offsets[index + 1] = pdf.length
        pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n'
      })
      const xrefOffset = pdf.length
      pdf += 'xref\n0 ' + (objectsText.length + 1) + '\n'
      pdf += '0000000000 65535 f \n'
      for (let index = 1; index <= objectsText.length; index++) {
        pdf += String(offsets[index]).padStart(10, '0') + ' 00000 n \n'
      }
      pdf += 'trailer\n<< /Size ' + (objectsText.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
      const bytes = new Uint8Array(pdf.length)
      for (let index = 0; index < pdf.length; index++) bytes[index] = pdf.charCodeAt(index) & 0xFF
      return new Blob([bytes], { type: 'application/pdf' })
    }

    const meta = [
      data.invoiceNumber ? 'Faktura: ' + data.invoiceNumber : '',
      data.paymentDateFrom ? 'Wpłata: ' + formatDate(data.paymentDateFrom) + (data.paymentDateTo && data.paymentDateTo !== data.paymentDateFrom ? '–' + formatDate(data.paymentDateTo) : '') : '',
      data.costDateFrom ? 'Koszty: ' + formatDate(data.costDateFrom) + (data.costDateTo && data.costDateTo !== data.costDateFrom ? '–' + formatDate(data.costDateTo) : '') : '',
      data.generatedDate ? 'Wygenerowano: ' + formatDate(data.generatedDate) : '',
    ].filter(Boolean).join('   •   ')

    const commands = [
      '1 1 1 rg 0 0 ' + pageWidth + ' ' + pageHeight + ' re f',
      textAt(margin, 792, 11, 'AEROINSTAL', 'F2', '0.03 0.50 0.82'),
      textAt(margin, 756, 24, 'Rozliczenie wspólników', 'F2'),
      textAt(margin, 735, 8, meta, 'F1', '0.47 0.53 0.60'),
      line(margin, 716, pageWidth - margin, 716),

      textAt(margin, 687, 8, 'WPŁATA', 'F2', '0.03 0.56 0.89'),
      textAt(margin, 660, 24, money(data.received), 'F2'),
      textAt(pageWidth - margin - 112, 663, 8, 'Faktycznie otrzymane', 'F1', '0.47 0.53 0.60'),
      line(margin, 640, pageWidth - margin, 640),

      textAt(margin, 616, 8, 'KOSZTY', 'F2', '0.03 0.56 0.89'),
      textAt(margin, 598, 7, 'Data', 'F1', '0.47 0.53 0.60'),
      textAt(margin + 78, 598, 7, 'Opis', 'F1', '0.47 0.53 0.60'),
      textAt(pageWidth - margin - 125, 598, 7, 'Kto zapłacił', 'F1', '0.47 0.53 0.60'),
      textAt(pageWidth - margin - 8, 598, 7, 'Kwota', 'F1', '0.47 0.53 0.60'),
    ]

    const rowStartY = 580
    const rowHeight = 25
    if (data.reportCosts.length === 0 && data.costsTotal > 0.01) {
      commands.push(
        textAt(margin, rowStartY, 8, 'Szczegóły kosztów nie są dostępne w zapisanej historii', 'F1', '0.47 0.53 0.60')
      )
    }
    data.reportCosts.forEach((cost, index) => {
      const y = rowStartY - index * rowHeight
      commands.push(
        textAt(margin, y, 8, formatDate(cost.month), 'F1', '0.39 0.45 0.52'),
        textAt(
            margin + 78,
            y,
            8,
            String(cost.description || cost.category || 'Inne').length > 42
              ? String(cost.description || cost.category || 'Inne').slice(0, 39) + '...'
              : (cost.description || cost.category || 'Inne'),
            'F1'
          ),
        textAt(pageWidth - margin - 125, y, 8, cost.paidBy || '—', 'F1', '0.39 0.45 0.52'),
        textAt(pageWidth - margin - 8, y, 8, money(cost.netAmount ?? cost.amount), 'F2'),
        line(margin, y - 7, pageWidth - margin, y - 7, '0.91 0.93 0.95', 0.5)
      )
    })

    const lastY = data.reportCosts.length ? rowStartY - (data.reportCosts.length - 1) * rowHeight : rowStartY
    const totalY = lastY - 32
    commands.push(
      textAt(margin, totalY, 9, 'Zysk po kosztach: ' + money(data.profitAfterCosts), 'F2', '0.39 0.45 0.52'),
      textAt(pageWidth - margin - 125, totalY, 9, 'Razem koszty', 'F2', '0.39 0.45 0.52'),
      textRight(pageWidth - margin, totalY, 10, money(data.costsTotal), 'F2'),
      line(margin, totalY - 18, pageWidth - margin, totalY - 18),
    )

    const payerTitleY = totalY - 43
    const cardY = payerTitleY - 64
    commands.push(
      textAt(margin, payerTitleY, 8, 'KTO POKRYŁ KOSZTY', 'F2', '0.03 0.56 0.89'),
      rect(margin, cardY, 245, 45, '0.97 0.98 0.99'),
      rect(margin + 263, cardY, 248, 45, '0.97 0.98 0.99'),
      textAt(margin + 12, cardY + 28, 8, partnerOne, 'F1', '0.39 0.45 0.52'),
      textAt(margin + 12, cardY + 10, 12, money(data.lukaszCosts), 'F2'),
      textAt(margin + 275, cardY + 28, 8, partnerTwo, 'F1', '0.39 0.45 0.52'),
      textAt(margin + 275, cardY + 10, 12, money(data.pawelCosts), 'F2'),
      textAt(margin, cardY - 18, 8, 'Łącznie koszty: ' + money(data.costsTotal), 'F2', '0.47 0.53 0.60')
    )

    const payoutTitleY = cardY - 55
    const payoutOneY = payoutTitleY - 28
    const payoutTwoY = payoutTitleY - 75
    commands.push(
      line(margin, payoutTitleY + 18, pageWidth - margin, payoutTitleY + 18),
      textAt(margin, payoutTitleY, 8, 'DO WYPŁATY', 'F2', '0.03 0.56 0.89'),
      rect(margin, payoutOneY - 14, contentWidth, 32, '0.92 0.96 0.99'),
      rect(margin, payoutTwoY - 14, contentWidth, 32, '0.92 0.96 0.99'),
      textAt(margin + 12, payoutOneY - 3, 10, partnerOne, 'F2'),
      textRight(pageWidth - margin, payoutOneY - 3, 12, money(data.lukaszShare), 'F2'),
      textAt(margin + 12, payoutTwoY - 3, 10, partnerTwo, 'F2'),
      textRight(pageWidth - margin, payoutTwoY - 3, 12, money(data.pawelShare), 'F2'),
    )

    if (data.balance > 0.01) {
      commands.push(
        textAt(margin, payoutTwoY - 38, 9, data.balanceDirection + ': ' + money(data.balance), 'F2', '0.03 0.56 0.89')
      )
    }

    const noteY = payoutTwoY - 61
    commands.push(
      textAt(margin, noteY, 7, 'Połowa zysku każdy plus zwrot kosztów zapłaconych z własnej kieszeni.', 'F1', '0.47 0.53 0.60'),
      line(margin, noteY - 18, pageWidth - margin, noteY - 18),
      textAt(margin, noteY - 38, 7, 'Dokument: ' + (data.invoiceNumber || formatDate(data.reportDate)), 'F1', '0.47 0.53 0.60'),
      line(margin, noteY - 73, margin + 150, noteY - 73, '0.68 0.73 0.78', 0.7),
      line(pageWidth - margin - 150, noteY - 73, pageWidth - margin, noteY - 73, '0.68 0.73 0.78', 0.7),
      textAt(margin + 75, noteY - 86, 7, partnerOne, 'F1', '0.47 0.53 0.60'),
      textAt(pageWidth - margin - 75, noteY - 86, 7, partnerTwo, 'F1', '0.47 0.53 0.60'),
      textAt(margin, 36, 6, 'Wygenerowano w Aeroinstal', 'F1', '0.55 0.60 0.66')
    )

    const content = commands.join('\n')
    const objectsText = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageWidth + ' ' + pageHeight + '] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
      '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream',
    ]

    let pdf = '%PDF-1.4\n%\xFF\xFF\xFF\xFF\n'
    objectsText.forEach((object, index) => {
      offsets[index + 1] = pdf.length
      pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n'
    })

    const xrefOffset = pdf.length
    pdf += 'xref\n0 ' + (objectsText.length + 1) + '\n'
    pdf += '0000000000 65535 f \n'
    for (let i = 1; i <= objectsText.length; i++) {
      pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n'
    }
    pdf += 'trailer\n<< /Size ' + (objectsText.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'

    const bytes = new Uint8Array(pdf.length)
    for (let i = 0; i < pdf.length; i++) bytes[i] = pdf.charCodeAt(i) & 0xFF
    return new Blob([bytes], { type: 'application/pdf' })
  }

  const shareDistributionGraphic = async (distribution = null) => {
    try {
      setReportBusy(true)

      // PDF jest tworzony synchronicznie przed pierwszym await.
      // Dzięki temu kliknięcie nadal posiada aktywację i iOS może otworzyć
      // natywne okno udostępniania.
      const pdfBlob = createDistributionPdf(distribution)
      const file = new File(
        [pdfBlob],
        'rozliczenie-wspolnikow.pdf',
        { type: 'application/pdf' }
      )

      if (
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({ files: [file] })
        return
      }

      const url = URL.createObjectURL(pdfBlob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'rozliczenie-wspolnikow.pdf'
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      await showCustomAlert('PDF został przygotowany. Możesz go teraz udostępnić z aplikacji Pliki.')
    } catch (error) {
      if (error?.name === 'AbortError') return
      console.error('Nie udało się udostępnić raportu PDF:', error)
      await showCustomAlert('Nie udało się przygotować PDF. Spróbuj ponownie.')
    } finally {
      setReportBusy(false)
    }
  }

  const sendDistributionPdfToMessenger = async (distribution = null) => {
    try {
      setReportBusy(true)

      // Przygotuj rzeczywisty plik PDF i przekaż go do natywnego arkusza
      // udostępniania iOS/Android. Użytkownik wybiera Messenger i rozmowę;
      // odbiorca dostaje załącznik PDF, a nie adres blob strony.
      const pdfBlob = createDistributionPdf(distribution)
      const file = new File(
        [pdfBlob],
        'rozliczenie-wspolnikow.pdf',
        { type: 'application/pdf' }
      )

      if (
        navigator.share &&
        navigator.canShare &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: 'Rozliczenie Aeroinstal',
          files: [file],
        })
        return
      }

      // Przeglądarki bez udostępniania plików: zapisz PDF lokalnie.
      const url = URL.createObjectURL(pdfBlob)
      const link = document.createElement('a')
      link.href = url
      link.download = 'rozliczenie-wspolnikow.pdf'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 60000)
      await showCustomAlert('PDF został pobrany. Ta przeglądarka nie obsługuje bezpośredniego udostępniania plików. Otwórz PDF z Plików i wybierz Messenger.')
    } catch (error) {
      if (error?.name === 'AbortError') return
      console.error('Nie udało się udostępnić PDF do Messengera:', error)
      await showCustomAlert('Nie udało się przygotować PDF do udostępnienia. Spróbuj ponownie.')
    } finally {
      setReportBusy(false)
    }
  }

  const openDistributionPdf = (distribution = null) => {
    const data = getDistributionReportData(distribution)
    const esc = (value) => String(value ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#039;')

    const meta = [
      data.invoiceNumber ? 'Faktura: ' + data.invoiceNumber : '',
      data.paymentDateFrom ? 'Wpłata: ' + formatDate(data.paymentDateFrom) + (data.paymentDateTo && data.paymentDateTo !== data.paymentDateFrom ? '–' + formatDate(data.paymentDateTo) : '') : '',
      data.costDateFrom ? 'Koszty: ' + formatDate(data.costDateFrom) + (data.costDateTo && data.costDateTo !== data.costDateFrom ? '–' + formatDate(data.costDateTo) : '') : '',
      data.generatedDate ? 'Wygenerowano: ' + formatDate(data.generatedDate) : '',
    ].filter(Boolean).join('   •   ')

    const paymentsHtml = data.payments.map((payment) =>
      '<tr><td>' + esc(formatDate(payment.paidAt)) + '</td><td class="money">' + esc(formatMoney(payment.amount)) + '</td></tr>'
    ).join('')

    const costsHtml = data.reportCosts.map((cost) =>
      '<tr><td>' + esc(formatDate(cost.month)) + '</td><td>' + esc(cost.description || cost.category || 'Inne') +
      '</td><td>' + esc(cost.paidBy || '—') + '</td><td class="money">' + esc(formatMoney(cost.netAmount ?? cost.amount)) + '</td></tr>'
    ).join('')

    const html = '<!doctype html><html lang="pl"><head><meta charset="utf-8"><title>Rozliczenie wspólników</title><style>' +
      '*{box-sizing:border-box}body{margin:0;background:#fff;color:#101a33;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif}.page{width:210mm;min-height:297mm;margin:0 auto;padding:24px;background:#fff}' +
      '.logo{display:block;width:120px;height:auto;margin-bottom:18px}.brand-title{font-size:28px;line-height:1.15;font-weight:800;margin:0}.meta{font-size:13px;color:#7a8798;margin-top:8px;white-space:nowrap}.section{padding:20px 0;border-top:1px solid #dfe7ef}.first{margin-top:22px}.label{font-size:11px;letter-spacing:1.4px;color:#118fe2;font-weight:800}.payment{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;margin-top:9px}.big{font-size:32px;font-weight:800}.muted{font-size:13px;color:#7a8798}.cost-table{width:100%;border-collapse:collapse;margin-top:14px}.cost-table th,.cost-table td{text-align:left;padding:9px 6px;border-bottom:1px solid #e8eef4;font-size:12px}.cost-table th{font-size:10px;color:#7a8798;font-weight:700}.cost-table .money{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}.total{display:flex;justify-content:flex-end;gap:24px;margin-top:12px;font-size:15px;font-weight:800}.tiles{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.tile{padding:14px;background:#f8fafc;border-radius:12px}.tile span{display:block;font-size:12px;color:#64748b}.tile strong{display:block;margin-top:5px;font-size:22px}.tile-note{margin-top:8px;font-size:12px;color:#7a8798}.payout{margin-top:12px;display:grid;gap:8px}.payout-row{display:flex;justify-content:space-between;align-items:center;padding:13px 15px;border-radius:12px;background:#eaf4fd}.payout-row strong{font-size:22px;font-variant-numeric:tabular-nums}.balance{margin-top:11px;font-size:15px;font-weight:800;color:#118fe2}.note{margin-top:9px;font-size:12px;color:#7a8798}.footer{margin-top:25px;padding-top:18px;border-top:1px solid #dfe7ef;color:#7a8798;font-size:11px}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:70px;margin-top:42px}.sig{border-top:1px solid #aeb9c6;text-align:center;padding-top:7px}.sig span{font-size:11px}.generated{margin-top:28px;color:#9aa6b5;font-size:10px}' +
      '@media print{body{background:#fff}.page{width:210mm;min-height:297mm;padding:24px;margin:0;border-radius:0}.tile{border-radius:12px}}' +
      '</style></head><body><main class="page">' +
      '<img class="logo" src="' + esc(logo) + '" alt="Aeroinstal"/><h1 class="brand-title">Rozliczenie wspólników</h1><div class="meta">' + esc(meta) + '</div>' +
      '<section class="section first"><div class="label">WPŁATA</div><div class="payment"><div class="big">' + esc(formatMoney(data.received)) + '</div><div class="muted">Faktycznie otrzymane</div></div></section>' +
      '<section class="section"><div class="label">KOSZTY</div><table class="cost-table"><thead><tr><th>Data</th><th>Opis</th><th>Kto zapłacił</th><th class="money">Kwota</th></tr></thead><tbody>' +
      (costsHtml || '<tr><td colspan="4">Brak kosztów</td></tr>') + '</tbody></table><div class="total"><span>Razem koszty</span><span>' + esc(formatMoney(data.costsTotal)) + '</span></div></section>' +
      '<section class="section"><div class="label">ZYSK PO KOSZTACH</div><div style="margin-top:10px;font-size:28px;font-weight:800;color:#118fe2;font-variant-numeric:tabular-nums">' + esc(formatMoney(data.profitAfterCosts)) + '</div></section>' +
      '<section class="section"><div class="label">KTO POKRYŁ KOSZTY</div><div class="tiles"><div class="tile"><span>' + esc(partnerOne) + '</span><strong>' + esc(formatMoney(data.lukaszCosts)) + '</strong></div><div class="tile"><span>' + esc(partnerTwo) + '</span><strong>' + esc(formatMoney(data.pawelCosts)) + '</strong></div></div><div class="tile-note">Łącznie koszty: ' + esc(formatMoney(data.costsTotal)) + '</div></section>' +
      '<section class="section"><div class="label">DO WYPŁATY</div><div class="payout"><div class="payout-row"><span>' + esc(partnerOne) + '</span><strong>' + esc(formatMoney(data.lukaszShare)) + '</strong></div><div class="payout-row"><span>' + esc(partnerTwo) + '</span><strong>' + esc(formatMoney(data.pawelShare)) + '</strong></div></div>' +
      (data.balance > 0.01 ? '<div class="balance">' + esc(data.balanceDirection) + ': ' + esc(formatMoney(data.balance)) + '</div>' : '') +
      '<div class="note">Połowa zysku każdy plus zwrot kosztów zapłaconych z własnej kieszeni.</div></section>' +
      '<footer class="footer"><div>Dokument: ' + esc(data.invoiceNumber || formatDate(data.reportDate)) + '</div><div class="signatures"><div class="sig"><span>' + esc(partnerOne) + '</span></div><div class="sig"><span>' + esc(partnerTwo) + '</span></div></div><div class="generated">Wygenerowano w Aeroinstal</div></footer>' +
      '</main><script>window.onload=function(){window.focus();window.print()}</script></body></html>'

    const printWindow = window.open('', '_blank')
    if (!printWindow) {
      showCustomAlert('Przeglądarka zablokowała raport. Zezwól na wyskakujące okna.')
      return
    }
    printWindow.document.open()
    printWindow.document.write(html)
    printWindow.document.close()
  }


  const handleReverseDistribution = async (distribution) => {
    if (settlementSavingRef.current) return
    if (!distribution?.id || distribution.status === 'reversed') return

    const confirmed = await showCustomConfirm(
      'Cofnąć to rozliczenie?\n\nWpłaty i koszty wrócą do nierozliczonych i będą mogły zostać użyte w kolejnym podziale.'
    )
    if (!confirmed || settlementSavingRef.current) return
    settlementSavingRef.current = true

    try {
      setSettlementSaving(true)
      const reversed = await reverseProfitDistribution(distribution.id, 'Cofnięte przez użytkownika')
      setProfitDistributions((current) =>
        current.map((item) => item.id === reversed.id ? reversed : item)
      )
      if (reportDistribution?.id === reversed.id) {
        setReportDistribution(null)
      }
      await showCustomAlert('Rozliczenie zostało cofnięte. Wpłaty i koszty są ponownie dostępne do podziału.')
    } catch (error) {
      console.error('Nie udało się cofnąć rozliczenia:', error)
      await showCustomAlert('Nie udało się cofnąć rozliczenia.')
    } finally {
      settlementSavingRef.current = false
      setSettlementSaving(false)
    }
  }

  const distributeAvailableProfit = async () => {
    if (settlementSavingRef.current) return
    if (unallocatedPayments.length === 0 || splitTotal <= 0.01) {
      await showCustomAlert('Brak nierozliczonych pieniędzy do podziału.')
      return
    }

    const currentProfit = Math.round((unallocatedReceivedNet - costsForCurrentDistributionNet + Number.EPSILON) * 100) / 100
    const confirmed = window.confirm(
      `Wpływy netto: ${formatMoney(unallocatedReceivedNet)}
Koszty uwzględnione w tym podziale: ${formatMoney(costsForCurrentDistributionNet)}
Koszty pozostające po tym podziale: ${formatMoney(costsRemainingAfterDistributionNet)}
Zysk po kosztach uwzględnionych w tym podziale: ${formatMoney(currentProfit)}

Podział wypłaty z korektą kosztów opłaconych przez wspólników:
Bazowo 50/50: ${formatMoney(splitAmount)} na osobę
Korekta za koszty uwzględnione w tym podziale: ${formatMoney(Math.abs(unallocatedCostBalance))}

${partnerOne}: ${formatMoney(partnerOneSplitAmount)}
${partnerTwo}: ${formatMoney(partnerTwoSplitAmount)}`
    )

    if (!confirmed) return
    if (settlementSavingRef.current) return
    settlementSavingRef.current = true

    try {
      setSettlementSaving(true)

      const saved = await createProfitDistribution({
        distributionDate: getTodayString(),
        receivedNet: unallocatedReceivedNet,
        costsNet: costsForCurrentDistributionNet,
        // Zysk to wpływy netto pomniejszone o koszty przypisane do tego podziału.
        profit: currentProfit,
        lukaszShare: partnerOneSplitAmount,
        pawelShare: partnerTwoSplitAmount,
        paymentIds: unallocatedPayments.map((payment) => payment.id),
        costIds: costsForCurrentDistribution.map((cost) => cost.id),
        note: 'Podział wpływów 50/50 z korektą kosztów opłaconych przez wspólników',
      })

      setProfitDistributions((current) =>
        current.some((item) => item.id === saved.id)
          ? current.map((item) => item.id === saved.id ? saved : item)
          : [saved, ...current]
      )
      setReportDistribution(saved)

      await showCustomAlert(
        `Podział zapisany: ${partnerOne} ${formatMoney(saved.lukaszShare)}, ${partnerTwo} ${formatMoney(saved.pawelShare)}.`
      )
    } catch (error) {
      console.error('Nie udało się zapisać podziału pieniędzy:', error)
      await showCustomAlert('Nie udało się zapisać podziału pieniędzy.')
    } finally {
      settlementSavingRef.current = false
      setSettlementSaving(false)
    }
  }

  const openCostSheet = () => {
    setCostFormError('')
    setCostFieldErrors({})
    setShowForm(true)
  }

  const addCost = async () => {
    const amount = parseDecimal(newCost.amount)
    const errors = {}

    if (!amount || amount <= 0) errors.amount = 'Podaj kwotę większą od 0.'
    if (!newCost.category) errors.category = 'Wybierz kategorię.'
    if (!newCost.date) errors.date = 'Podaj datę kosztu.'

    if (Object.keys(errors).length > 0) {
      setCostFieldErrors(errors)
      setCostFormError('')
      return
    }

    const rate = Number(newCost.vatRate || 0)
    const roundMoney = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100
    const grossAmount = newCost.amountBasis === 'brutto'
      ? roundMoney(amount)
      : roundMoney(amount * (1 + rate / 100))
    const netAmount = newCost.amountBasis === 'brutto'
      ? roundMoney(amount / (1 + rate / 100))
      : roundMoney(amount)
    const vatAmount = roundMoney(grossAmount - netAmount)

    const cost = {
      type: 'cost',
      amount: netAmount,
      amountBasis: newCost.amountBasis,
      vatRate: rate,
      netAmount,
      vatAmount,
      grossAmount,
      category: newCost.category,
      month: newCost.date,
      description: newCost.description.trim(),
      paidBy: newCost.paidBy,
    }

    if (costSavingRef.current) return
    costSavingRef.current = true
    setCostSaving(true)
    setCostFormError('')

    try {
      const savedCost = await createFinance(cost)
      setCosts((currentCosts) =>
        currentCosts.some((item) => item.id === savedCost.id)
          ? currentCosts
          : [savedCost, ...currentCosts]
      )
    } catch (error) {
      console.error('Nie udało się zapisać kosztu w Supabase:', error)
      setCostFormError('Nie udało się zapisać kosztu. Spróbuj ponownie.')
      costSavingRef.current = false
      setCostSaving(false)
      return
    }

    setNewCost({
      category: '',
      amount: '',
      amountBasis: 'brutto',
      vatRate: '23',
      paidBy: partnerOne,
      description: '',
      date: getTodayString(),
    })
    setCostFieldErrors({})
    setCostFormError('')
    setShowForm(false)
    costSavingRef.current = false
    setCostSaving(false)
    setCostToast(true)
    window.setTimeout(() => setCostToast(false), 2000)
  }

  const isCostInActiveDistribution = (costId) =>
    profitDistributions.some(
      (distribution) =>
        distribution.status !== 'reversed' &&
        (distribution.costIds || []).some((id) => String(id) === String(costId))
    )

  const removeCost = async (costId) => {
    if (isCostInActiveDistribution(costId)) {
      showCustomAlert(
        'Nie można usunąć kosztu uwzględnionego w aktywnym rozliczeniu. Najpierw cofnij to rozliczenie w historii.'
      )
      return
    }

    try {
      await deleteFinance(costId)
      setCosts((currentCosts) =>
        currentCosts.filter((cost) => cost.id !== costId)
      )
    } catch (error) {
      console.error('Nie udało się usunąć kosztu z Supabase:', error)
      showCustomAlert('Nie udało się usunąć kosztu z Supabase.')
    }
  }

  const startEditCost = (cost) => {
    if (isCostInActiveDistribution(cost.id)) {
      showCustomAlert(
        'Nie można edytować kosztu uwzględnionego w aktywnym rozliczeniu. Najpierw cofnij to rozliczenie w historii.'
      )
      return
    }

    setEditingCostId(cost.id)
    setEditCost({
      category: cost.category || 'ZUS',
      amount: String(cost.amount ?? ''),
      paidBy: cost.paidBy || partnerOne,
      description: cost.description || '',
      date: cost.month || getTodayString(),
    })
    setShowForm(false)
  }

  const cancelEditCost = () => {
    setEditingCostId(null)
    setEditCost({
      category: 'ZUS',
      amount: '',
      paidBy: partnerOne,
      description: '',
      date: getTodayString(),
    })
  }

  const saveEditCost = async () => {
    const amount = parseDecimal(editCost.amount)

    if (!amount || amount <= 0) {
      showCustomAlert('Podaj prawidłową kwotę.')
      return
    }

    if (!editCost.date) {
      showCustomAlert('Podaj datę kosztu.')
      return
    }

    const currentCost = costs.find((cost) => cost.id === editingCostId)

    if (isCostInActiveDistribution(editingCostId)) {
      showCustomAlert(
        'Nie można edytować kosztu uwzględnionego w aktywnym rozliczeniu. Najpierw cofnij to rozliczenie w historii.'
      )
      return
    }

    if (!currentCost) {
      showCustomAlert('Nie znaleziono kosztu do edycji.')
      cancelEditCost()
      return
    }

    const amounts = calculateEditedCostAmounts(
      amount,
      currentCost.vatRate ?? 0
    )

    const updatedCost = {
      ...currentCost,
      type: 'cost',
      ...amounts,
      category: editCost.category,
      month: editCost.date,
      description: editCost.description.trim(),
      paidBy: editCost.paidBy,
    }

    try {
      const savedCost = await updateFinance(updatedCost)
      setCosts((currentCosts) =>
        currentCosts.map((cost) =>
          cost.id === savedCost.id ? savedCost : cost
        )
      )
      cancelEditCost()
    } catch (error) {
      console.error('Nie udało się zmienić kosztu w Supabase:', error)
      showCustomAlert('Nie udało się zmienić kosztu w Supabase. Zmiana nie została zapisana.')
    }
  }

  const costPreviewAmount = parseDecimal(newCost.amount)
  const costPreviewRate = Number(newCost.vatRate || 0)
  const costPreviewGross = newCost.amountBasis === 'brutto'
    ? costPreviewAmount
    : costPreviewAmount * (1 + costPreviewRate / 100)
  const costPreviewNet = newCost.amountBasis === 'brutto'
    ? costPreviewAmount / (1 + costPreviewRate / 100)
    : costPreviewAmount
  const costPreviewVat = costPreviewGross - costPreviewNet

  return (
    <div className="sub-page finance-page">

      <div className="page-heading finance-page-heading">
        <div>
          <div className="small-label">{settings?.company?.shortName || 'Twoja firma'}</div>
          <h1>Finanse</h1>
          <div className="finance-page-subtitle">Kontrola pieniędzy, należności i kosztów</div>
        </div>

        {!showForm && !editingCostId && (
          <button
            type="button"
            className="finance-header-add-button"
            onClick={openCostSheet}
          >
            <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
            Dodaj koszt
          </button>
        )}
      </div>

      <section className="detail-card receivables-card">
        <div className="receivables-header">
          <div>
            <div className="small-label">NALEŻNOŚCI</div>
            <h2>Do odzyskania</h2>
          </div>
          <div className="receivables-total">
            <div><span>Netto</span><strong>{formatMoney(totalReceivablesNet)}</strong></div>
            <div><span>VAT</span><strong>{formatMoney(totalReceivablesVat)}</strong></div>
            <div><span>Brutto</span><strong>{formatMoney(totalReceivables)}</strong></div>
          </div>
        </div>
        <div className="receivables-summary">
          <span>{receivables.length} {receivables.length === 1 ? 'nieopłacona należność' : 'nieopłacone należności'}</span>
          {overdueReceivables > 0 && <strong className="receivables-overdue-pill"><span aria-hidden="true" />Zaległe: {formatMoney(overdueReceivables)}</strong>}
        </div>
        {receivables.length > 0 ? (
          <div className="receivables-list">
            {receivables.map((item) => {
              const overdueDays = item.isOverdue
                ? Math.max(1, Math.ceil((new Date(getTodayString()) - new Date(item.dueDate)) / 86400000))
                : 0
              const dueLabel = item.isOverdue
                ? `Zaległość ${overdueDays} dni`
                : `Termin ${new Date(item.dueDate).toLocaleDateString('pl-PL')}`
              return (
                <button
                  type="button"
                  className="receivable-row"
                  key={item.id}
                  onClick={() =>
                    item.invoiceId
                      ? onOpenInvoice?.(item.invoiceId)
                      : onOpenJob?.(item.job)
                  }
                >
                  <div className="receivable-row-top">
                    <div className="receivable-main">
                      <strong>{item.invoiceNumber || item.job.name || 'Bez nazwy'}</strong>
                      <span>{item.clientName}</span>
                    </div>
                    <div className="receivable-amount">
                      <strong>Pozostało: {formatMoney(item.remaining)}</strong>
                      <small>z {formatMoney(item.invoiceValue)} brutto</small>
                    </div>
                  </div>
                  <div className="receivable-row-bottom">
                    <span>
                      {formatMoney(item.remainingNet)} netto / {formatMoney(item.remainingVat)} VAT
                    </span>
                    <span className={item.isOverdue ? 'client-payment-overdue' : 'client-payment-due'}>
                      {dueLabel}
                    </span>
                    <span className="receivable-arrow" aria-hidden="true">
                      <ChevronRight size={18} strokeWidth={1.75} />
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="receivables-empty">Wszystkie należności są rozliczone.</div>
        )}
      </section>

      <div className="detail-card finance-month-card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
          }}
        >
          <button
            className="restore-button"
            onClick={() => changeMonth(-1)}
            aria-label="Poprzedni miesiąc"
            className="finance-month-arrow"
          >
            <ChevronLeft size={20} strokeWidth={1.75} />
          </button>

          <button
            onClick={() => setShowMonthPicker((value) => !value)}
            aria-expanded={showMonthPicker}
            className="finance-month-title"
          >
            {monthTitle} <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            className="restore-button"
            onClick={() => changeMonth(1)}
            aria-label="Następny miesiąc"
            className="finance-month-arrow"
          >
            <ChevronRight size={20} strokeWidth={1.75} />
          </button>
        </div>

        {showMonthPicker && (() => {
          const monthNames = Array.from({ length: 12 }, (_, index) =>
            new Intl.DateTimeFormat('pl-PL', { month: 'long' }).format(
              new Date(2026, index, 1)
            )
          )

          const currentYear = today.getFullYear()

          // Pokazujemy również lata bez żadnych danych, żeby można było
          // swobodnie przejść wstecz i zacząć prowadzić historię finansów.
          const dataYears = [
            ...Array.from({ length: 11 }, (_, index) => currentYear - index),
            ...costs
              .map((cost) => cost.month?.slice(0, 4))
              .filter(Boolean)
              .map(Number),
            ...jobs
              .map((job) => job.completedAt?.slice(0, 4))
              .filter(Boolean)
              .map(Number),
          ]

          const years = [...new Set(dataYears)]
            .filter((year) => Number.isFinite(year) && year <= currentYear)
            .sort((a, b) => b - a)

          return (
            <div
              style={{
                position: 'absolute',
                top: 'calc(100% - 2px)',
                right: '12px',
                left: '12px',
                zIndex: 1000,
                background: '#fff',
                border: '1px solid #dfe5ec',
                borderRadius: '16px',
                boxShadow: '0 10px 28px rgba(0,0,0,0.12)',
                padding: '10px',
                maxHeight: '360px',
                overflowY: 'auto',
              }}
            >
              {years.map((year) => {
                const yearSelected = String(year) === String(selectedYear)
                return (
                  <div key={year} style={{ marginBottom: '6px' }}>
                    <button
                      onClick={() => {
                        if (!yearSelected) {
                          setSelectedMonthKey(`${year}-${String(selectedMonthNumber).padStart(2, '0')}`)
                        }
                      }}
                      style={{
                        width: '100%',
                        border: 'none',
                        background: yearSelected ? '#eef4fb' : 'transparent',
                        borderRadius: '10px',
                        padding: '9px 10px',
                        textAlign: 'left',
                        fontSize: '16px',
                        fontWeight: 700,
                        color: '#1f2937',
                        cursor: 'pointer',
                      }}
                    >
                      {year}
                    </button>

                    {yearSelected && (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(3, 1fr)',
                          gap: '6px',
                          padding: '7px 4px 4px',
                        }}
                      >
                        {monthNames.map((name, index) => {
                          const monthNumber = index + 1
                          const monthKey = `${year}-${String(monthNumber).padStart(2, '0')}`
                          const isSelected = monthKey === selectedMonthKey

                          return (
                            <button
                              key={monthKey}
                              onClick={() => {
                                setSelectedMonthKey(monthKey)
                                setShowMonthPicker(false)
                              }}
                              style={{
                                border: 'none',
                                background: isSelected ? '#1f5f8b' : '#f6f8fb',
                                color: isSelected ? '#fff' : '#273444',
                                borderRadius: '9px',
                                padding: '9px 5px',
                                fontSize: '13px',
                                cursor: 'pointer',
                                textTransform: 'capitalize',
                              }}
                            >
                              {name}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )
        })()}
      </div>

      <section className="finance-command-center">
        <div className="finance-kpi-grid">
          <div className="finance-kpi-card finance-kpi-revenue">
            <span>OTRZYMANE</span>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginTop: '8px' }}>
              <div>
                <small style={{ display: 'block', fontWeight: 800, opacity: 0.72 }}>NETTO</small>
                <strong>{formatMoney(monthRevenueNet)}</strong>
              </div>
              <div>
                <small style={{ display: 'block', fontWeight: 800, opacity: 0.72 }}>BRUTTO</small>
                <strong>{formatMoney(monthRevenueGross)}</strong>
              </div>
            </div>
            <small>Faktycznie otrzymane pieniądze</small>
          </div>
          <div className="finance-kpi-card">
            <span>KOSZTY</span>
            <strong>{formatMoney(totalCosts)}</strong>
            <small>{monthCosts.length} wpisów w miesiącu</small>
          </div>
          <div className="finance-kpi-card finance-kpi-split">
            <span>DO PODZIAŁU 50/50</span>
            <strong>{formatMoney(splitAmount)}</strong>
            <small>Nowe wpłaty + korekta nierozliczonych kosztów</small>
          </div>
        </div>

        <div className="finance-quick-actions">
          <button type="button" className="finance-quick-action" onClick={() => onOpenInvoices?.()}>
            <Receipt size={20} strokeWidth={1.75} aria-hidden="true" />
            <div><strong>Faktury</strong><small>{invoicesToIssue} do wystawienia</small></div>
          </button>
          <button type="button" className="finance-quick-action" onClick={() => onOpenJobs?.('active')}>
            <Wrench size={20} strokeWidth={1.75} aria-hidden="true" />
            <div><strong>Realizacje</strong><small>{partiallyPaidReceivables} częściowo opłaconych</small></div>
          </button>
        </div>

        <div className="finance-settlement-card">
          <div className="finance-settlement-header">
            <div>
              <div className="finance-overview-label">PODZIAŁ WPŁATY</div>
              <h2>{formatMoney(splitTotal)} do podziału</h2>
              <p>Podział 50/50 z automatycznym uwzględnieniem nierozliczonych kosztów.</p>
            </div>
            <Wallet className="finance-command-icon" size={22} strokeWidth={1.75} aria-hidden="true" />
          </div>

          <div className="finance-settlement-people">
            <div className="finance-settlement-person">
              <span>{partnerOne}</span>
              <strong>{formatMoney(partnerOneSplitAmount)}</strong>
            </div>
            <div className="finance-settlement-divider" aria-hidden="true" />
            <div className="finance-settlement-person">
              <span>{partnerTwo}</span>
              <strong>{formatMoney(partnerTwoSplitAmount)}</strong>
            </div>
          </div>

          <div className="finance-settlement-details">
            <div>
              <span>Nierozliczone koszty</span>
              <strong>{formatMoney(unallocatedCostsNet)}</strong>
            </div>
          </div>

          <div className="aero-report-shell">
            <div className="aero-report-actions">
              <button type="button" className="aero-report-action" onClick={() => shareDistributionGraphic(activeReportDistribution)} disabled={reportBusy || (!activeReportDistribution && splitTotal <= 0.01)}>
                <Share2 size={16} strokeWidth={1.8} aria-hidden="true" />
                Udostępnij PDF
              </button>
              <button type="button" className="aero-report-action" onClick={() => sendDistributionPdfToMessenger(activeReportDistribution)} disabled={reportBusy || (!activeReportDistribution && splitTotal <= 0.01)}>
                <Share2 size={16} strokeWidth={1.8} aria-hidden="true" />
                Przygotuj PDF do Messengera
              </button>
              <button type="button" className="aero-report-action" onClick={() => copyDistributionSummary(activeReportDistribution)} disabled={!activeReportDistribution && splitTotal <= 0.01}>
                <Copy size={16} strokeWidth={1.8} aria-hidden="true" />
                Kopiuj podsumowanie
              </button>
              <button type="button" className="aero-report-action" onClick={() => openDistributionPdf(activeReportDistribution)} disabled={!activeReportDistribution && splitTotal <= 0.01}>
                <Download size={16} strokeWidth={1.8} aria-hidden="true" />
                Pobierz PDF
              </button>
            </div>
            <span className="aero-report-note">Po zapisaniu podziału raport zachowuje dokładnie jego wpłatę, koszty i daty.</span>
          </div>

          <div className="finance-settlement-actions">
            <button
              type="button"
              className="finance-settle-button"
              onClick={distributeAvailableProfit}
              disabled={settlementSaving || splitAmount <= 0.01}
            >
              Podziel {formatMoney(splitTotal)}
            </button>

            {Math.abs(partnerCostBalance) > 0.01 && (
              <button
                type="button"
                className="finance-partial-settle-button"
                onClick={confirmFullPartnerSettlement}
                disabled={settlementSaving}
              >
                Rozlicz saldo
              </button>
            )}
          </div>

          {costsRemainUnallocated && unallocatedCostsNet > costsForCurrentDistributionNet + 0.01 && (
            <div className="finance-settlement-warning">
              Koszty są większe niż bieżąca wpłata. Zostaną przeniesione do kolejnej wpłaty.
            </div>
          )}
        </div>

        {(profitDistributions.length > 0 || partnerTransfers.length > 0) && (
          <section className="finance-history-card detail-card">
            <div className="finance-history-header">
              <div>
                <div className="finance-overview-label">ARCHIWUM</div>
                <h2>Historia podziałów i rozliczeń</h2>
                <p>Podziały wpłat 50/50 wraz z informacją o wyrównaniu salda wspólników.</p>
              </div>
            </div>
            <div className="finance-history-list">
              {profitDistributions
                .filter((item) => Number(item.receivedNet || item.profit || 0) > 0.01)
                .map((item) => {
                  const relatedTransfer = findDistributionTransfer(
                    item,
                    profitDistributions,
                    partnerTransfers
                  )
                  return {
                    ...item,
                    relatedTransfer,
                    historyId: 'distribution-' + item.id,
                    historyDate: item.createdAt || item.distributionDate,
                  }
                })
                .sort((a, b) => String(b.historyDate || '').localeCompare(String(a.historyDate || '')))
                .map((item) => {
                  const isOpen = historyOpenId === item.historyId
                  const reportData = getDistributionReportData(item)
                  return (
                    <div key={item.historyId} className={'finance-history-item' + (isOpen ? ' is-open' : '')}>
                      <button type="button" className="finance-history-main" onClick={() => setHistoryOpenId(isOpen ? null : item.historyId)}>
                        <span className="finance-history-date">{formatDate(item.distributionDate)}</span>
                        <span className="finance-history-summary">
                          <>
                            <strong>{formatMoney(item.receivedNet)}</strong>
                            <small>{partnerOne} {formatMoney(item.lukaszShare)} · {partnerTwo} {formatMoney(item.pawelShare)}</small>
                            {item.relatedTransfer && (
                              <small className="finance-history-settlement-note">
                                {item.relatedTransfer.fromPerson} oddaje {item.relatedTransfer.toPerson} {formatMoney(item.relatedTransfer.amount)}
                              </small>
                            )}
                          </>
                        </span>
                        <span className="finance-history-chevron">{isOpen ? '⌃' : '⌄'}</span>
                      </button>
                      {isOpen && (
                        <div className="finance-history-detail">
                          <div className="finance-history-stats">
                            <div><span>Wpłata</span><strong>{formatMoney(reportData.received)}</strong></div>
                            <div><span>Koszty razem</span><strong>{formatMoney(reportData.costsTotal)}</strong></div>
                            <div><span>{partnerOne} pokrył</span><strong>{formatMoney(reportData.reportCosts.filter((cost) => cost.paidBy === partnerOne).reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0))}</strong></div>
                            <div><span>{partnerTwo} pokrył</span><strong>{formatMoney(reportData.reportCosts.filter((cost) => cost.paidBy === partnerTwo).reduce((sum, cost) => sum + Number(cost.netAmount ?? cost.amount ?? 0), 0))}</strong></div>
                          </div>
                          <div className="aero-report-history-actions">
                            <button type="button" className="aero-report-action" onClick={() => shareDistributionGraphic(item)} disabled={reportBusy}><Share2 size={15} strokeWidth={1.8} aria-hidden="true" /> Udostępnij</button>
                            <button type="button" className="aero-report-action" onClick={() => sendDistributionPdfToMessenger(item)} disabled={reportBusy}><Share2 size={15} strokeWidth={1.8} aria-hidden="true" /> Przygotuj PDF do Messengera</button>
                            <button type="button" className="aero-report-action" onClick={() => copyDistributionSummary(item)} disabled={reportBusy}><Copy size={15} strokeWidth={1.8} aria-hidden="true" /> Kopiuj podsumowanie</button>
                            <button type="button" className="aero-report-action" onClick={() => openDistributionPdf(item)}><Download size={15} strokeWidth={1.8} aria-hidden="true" /> Pobierz PDF</button>
                            {item.status !== 'reversed' && (
                              <button type="button" className="finance-history-reverse" onClick={() => handleReverseDistribution(item)} disabled={settlementSaving}>↩️ Cofnij</button>
                            )}
                          </div>
                          <div className="finance-history-final">
                            <span>Podział końcowy</span>
                            <strong>{partnerOne} {formatMoney(item.lukaszShare)} · {partnerTwo} {formatMoney(item.pawelShare)}</strong>
                          </div>
                          {item.relatedTransfer && (
                            <div className="finance-history-final finance-history-settlement-note">
                              <span>Wyrównanie salda</span>
                              <strong>{item.relatedTransfer.fromPerson} oddaje {item.relatedTransfer.toPerson} {formatMoney(item.relatedTransfer.amount)}</strong>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
            </div>
          </section>
        )}

        <div className="finance-command-grid finance-command-grid-bottom">
          <div className="finance-command-card">
            <div className="finance-command-card-header">
              <div>
                <div className="finance-overview-label">TREND</div>
                <h2>Ostatnie 6 miesięcy</h2>
              </div>
            </div>

            <div className="finance-trend-chart">
              {!hasTrendData ? (
                <div className="finance-trend-empty">Brak danych</div>
              ) : (
                trendMonths.map((item) => (
                  <div className={`finance-trend-column${item.key === selectedMonthKey ? ' is-current' : ''}`} key={item.key}>
                    {item.revenue > 0 && <div className="finance-trend-value">{formatTrendValue(item.revenue)}</div>}
                    <div className="finance-trend-bars">
                      <div
                        className="finance-trend-bar finance-trend-bar-revenue"
                        style={{ height: item.revenue > 0 ? `${Math.max(6, (item.revenue / trendMax) * 100)}%` : '1px' }}
                        title={`Otrzymane: ${formatMoney(item.revenue)}`}
                      />
                    </div>
                    <span>{item.label}</span>
                  </div>
                ))
              )}
            </div>
            <div className="finance-trend-legend">
              <span><i className="finance-trend-dot finance-trend-dot-revenue" /> Otrzymane</span>
              <span><i className="finance-trend-dot finance-trend-dot-costs" /> Koszty</span>
            </div>
          </div>

          <div className="finance-command-card">
            <div className="finance-command-card-header">
              <div>
                <div className="finance-overview-label">WYMAGA UWAGI</div>
                <h2>Najważniejsze działania</h2>
              </div>
              <AlertTriangle className="finance-command-icon" size={20} strokeWidth={1.75} aria-hidden="true" />
            </div>

            {monthAlerts.length === 0 ? (
              <div className="finance-alert-empty">
                <span>✓</span>
                <div>
                  <strong>Wszystko rozliczone</strong>
                  <small>Brak pilnych spraw finansowych.</small>
                </div>
              </div>
            ) : (
              <div className="finance-alert-list">
                {monthAlerts.map((alert, index) => (
                  <div className={`finance-alert-item finance-alert-${alert.type}`} key={`${alert.title}-${index}`}>
                    <span className="finance-alert-icon" aria-hidden="true">
                      {alert.type === 'danger'
                        ? <AlertTriangle size={18} strokeWidth={1.75} />
                        : <Wallet size={18} strokeWidth={1.75} />}
                    </span>
                    <div>
                      <strong>{alert.title}</strong>
                      <small>{alert.text}</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="detail-card finance-cost-card">
        <div className="finance-cost-header finance-cost-header-modern">
          <div className="finance-cost-title-wrap">
            <div>
              <h2>Koszty</h2>
              <span>{monthTitle}</span>
            </div>
          </div>
          <strong className="finance-cost-total">{formatMoney(totalCosts)}</strong>
        </div>

        {monthCosts.length === 0 ? (
          <div className="cost-empty-state">
            <div className="cost-empty-icon" aria-hidden="true">
              <FileText size={18} strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="cost-empty-copy">
              <strong>Brak kosztów</strong>
              <span>Nie dodano jeszcze kosztów w tym miesiącu.</span>
            </div>
          </div>
        ) : (
          <div className="cost-table">
            <div className="cost-table-header" aria-hidden="true">
              <span>Kategoria</span>
              <span>Opis</span>
              <span>Data</span>
              <span>Zapłacił</span>
              <span className="cost-table-header-amount">Kwota</span>
              <span></span>
            </div>

            <div className="cost-table-body">
              {monthCosts.map((cost) => (
                <div
                  key={cost.id}
                  className={`cost-table-row ${editingCostId === cost.id ? 'cost-table-row-editing' : ''}`}
                >
                  <div className="cost-category-cell">
                    <CostIcon category={cost.category} />
                    <div>
                      <strong>{cost.category || 'Inne'}</strong>
                      <span className="cost-mobile-date">{formatDate(cost.month)}</span>
                    </div>
                  </div>

                  <div className="cost-description-cell">
                    <span>{cost.description || 'Bez opisu'}</span>
                  </div>

                  <div className="cost-date-cell">
                    {formatDate(cost.month)}
                  </div>

                  <div className="cost-payer-cell">
                    <span>{cost.paidBy || '—'}</span>
                  </div>

                  <div className="cost-amount-cell">
                    {formatMoney(cost.amount)}
                  </div>

                  <div className="cost-actions">
                    <button
                      type="button"
                      className={`cost-edit-button ${isCostInActiveDistribution(cost.id) ? 'cost-edit-button-locked' : ''}`}
                      onClick={() => startEditCost(cost)}
                      disabled={isCostInActiveDistribution(cost.id)}
                      aria-label={isCostInActiveDistribution(cost.id) ? `Koszt ${cost.category || 'Inne'} jest zablokowany w aktywnym rozliczeniu` : `Zmień koszt ${cost.category || 'Inne'} ${formatMoney(cost.amount)}`}
                      title={isCostInActiveDistribution(cost.id) ? 'Koszt uwzględniony w aktywnym rozliczeniu' : 'Zmień'}
                    >
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="m13.5 6.5 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className={`cost-delete-button ${isCostInActiveDistribution(cost.id) ? 'cost-delete-button-locked' : ''}`}
                      onClick={() => removeCost(cost.id)}
                      disabled={isCostInActiveDistribution(cost.id)}
                      aria-label={isCostInActiveDistribution(cost.id) ? `Koszt ${cost.category || 'Inne'} jest zablokowany w aktywnym rozliczeniu` : `Usuń koszt ${cost.category || 'Inne'} ${formatMoney(cost.amount)}`}
                      title={isCostInActiveDistribution(cost.id) ? 'Nie można usunąć kosztu z aktywnego rozliczenia' : 'Usuń'}
                    >
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="M5 7h14M10 11v6M14 11v6M9 7V4h6v3M7 7l1 14h8l1-14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {previousCosts.length > 0 && (
        <section className="detail-card finance-cost-card">
          <div className="finance-cost-header finance-cost-header-modern">
            <div className="finance-cost-title-wrap">
              <div>
                <h2>Koszty z poprzednich miesięcy</h2>
                <span>Historia — nie są ponownie potrącane z nowych podziałów</span>
              </div>
            </div>
            <strong className="finance-cost-total">{formatMoney(previousCostsTotal)}</strong>
          </div>
          <div className="cost-table">
            <div className="cost-table-header" aria-hidden="true">
              <span>Kategoria</span>
              <span>Opis</span>
              <span>Data</span>
              <span>Zapłacił</span>
              <span className="cost-table-header-amount">Kwota</span>
              <span></span>
            </div>
            <div className="cost-table-body">
              {previousCosts.map((cost) => (
                <div key={cost.id} className="cost-table-row">
                  <div className="cost-category-cell">
                    <CostIcon category={cost.category} />
                    <div>
                      <strong>{cost.category || 'Inne'}</strong>
                      <span className="cost-mobile-date">{formatDate(cost.month)}</span>
                    </div>
                  </div>
                  <div className="cost-description-cell"><span>{cost.description || 'Bez opisu'}</span></div>
                  <div className="cost-date-cell">{formatDate(cost.month)}</div>
                  <div className="cost-payer-cell"><span>{cost.paidBy || '—'}</span></div>
                  <div className="cost-amount-cell">{formatMoney(cost.amount)}</div>
                  <div />
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {editingCostId && (
        <div className="finance-cost-sheet-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget) cancelEditCost()
        }}>
          <div className="finance-cost-sheet" role="dialog" aria-modal="true" aria-labelledby="finance-edit-cost-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="finance-cost-sheet-handle" aria-hidden="true" />
            <div className="finance-cost-sheet-header">
              <div>
                <h2 id="finance-edit-cost-title">Zmień koszt</h2>
                <p>Edytuj wybrany wydatek</p>
              </div>
              <button type="button" className="finance-cost-sheet-close" onClick={cancelEditCost} aria-label="Zamknij">
                <X size={20} strokeWidth={1.8} />
              </button>
            </div>

            <div className="finance-cost-sheet-fields">
              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-edit-category">Kategoria</label>
                <div className="finance-cost-select-wrap">
                  <select id="finance-edit-category" value={editCost.category} onChange={(event) => setEditCost({ ...editCost, category: event.target.value })}>
                    {safeCategoryOptions.map((category) => <option key={category.name} value={category.name}>{category.name}</option>)}
                  </select>
                  <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                </div>
              </div>

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-edit-amount">Kwota netto</label>
                <div className="finance-cost-amount-wrap">
                  <input id="finance-edit-amount" type="text" inputMode="decimal" value={editCost.amount} onChange={(event) => setEditCost({ ...editCost, amount: event.target.value })} />
                  <span>zł</span>
                </div>
              </div>

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-edit-payer">Kto zapłacił</label>
                <div className="finance-cost-select-wrap">
                  <select id="finance-edit-payer" value={editCost.paidBy} onChange={(event) => setEditCost({ ...editCost, paidBy: event.target.value })}>
                    <option value={partnerOne}>{partnerOne}</option>
                    <option value={partnerTwo}>{partnerTwo}</option>
                  </select>
                  <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                </div>
              </div>

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-edit-date">Data</label>
                <input id="finance-edit-date" type="date" value={editCost.date} onChange={(event) => setEditCost({ ...editCost, date: event.target.value })} />
              </div>

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-edit-description">Opis <span>opcjonalnie</span></label>
                <textarea id="finance-edit-description" rows="2" value={editCost.description} onChange={(event) => setEditCost({ ...editCost, description: event.target.value })} />
              </div>
            </div>

            <div className="finance-cost-sheet-actions">
              <button type="button" className="finance-cost-sheet-cancel" onClick={cancelEditCost}>Anuluj</button>
              <button type="button" className="finance-cost-sheet-save" onClick={saveEditCost}>Zapisz zmiany</button>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <div className="finance-cost-sheet-backdrop" role="presentation" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !costSaving) setShowForm(false)
        }}>
          <div className="finance-cost-sheet" role="dialog" aria-modal="true" aria-labelledby="finance-cost-sheet-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="finance-cost-sheet-handle" aria-hidden="true" />
            <div className="finance-cost-sheet-header">
              <div>
                <h2 id="finance-cost-sheet-title">Dodaj koszt</h2>
                <p>Wprowadź nowy wydatek w firmie</p>
              </div>
              <button type="button" className="finance-cost-sheet-close" onClick={() => !costSaving && setShowForm(false)} aria-label="Zamknij" disabled={costSaving}>
                <X size={20} strokeWidth={1.8} />
              </button>
            </div>
            <div className="finance-cost-sheet-fields">
              <div className={`finance-cost-sheet-field${costFieldErrors.category ? ' has-error' : ''}`}>
                <label htmlFor="finance-cost-category">Kategoria</label>
                <div className="finance-cost-select-wrap">
                  <select id="finance-cost-category" value={newCost.category} onChange={(event) => {
                    setNewCost({ ...newCost, category: event.target.value })
                    setCostFieldErrors((current) => ({ ...current, category: undefined }))
                  }}>
                    <option value="">Wybierz kategorię</option>
                    {safeCategoryOptions.map((category) => <option key={category.name} value={category.name}>{category.name}</option>)}
                  </select>
                  <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                </div>
                {costFieldErrors.category && <small>{costFieldErrors.category}</small>}
              </div>

              <div className={`finance-cost-sheet-field${costFieldErrors.amount ? ' has-error' : ''}`}>
                <label htmlFor="finance-cost-amount">Kwota</label>
                <div className="finance-cost-amount-wrap">
                  <input id="finance-cost-amount" type="text" inputMode="decimal" placeholder="0,00" value={newCost.amount} onChange={(event) => {
                    setNewCost({ ...newCost, amount: event.target.value })
                    setCostFieldErrors((current) => ({ ...current, amount: undefined }))
                  }} />
                  <span>zł</span>
                </div>
                {costFieldErrors.amount && <small>{costFieldErrors.amount}</small>}
                {costPreviewAmount > 0 && (
                  <div className="finance-cost-amount-preview">
                    {newCost.amountBasis === 'brutto'
                      ? 'Netto ' + formatMoney(costPreviewNet) + ' zł · VAT ' + formatMoney(costPreviewVat) + ' zł'
                      : 'Brutto ' + formatMoney(costPreviewGross) + ' zł · VAT ' + formatMoney(costPreviewVat) + ' zł'}
                  </div>
                )}
              </div>

              <div className="finance-cost-sheet-field">
                <label>Kwota jest</label>
                <div className="finance-cost-segmented">
                  <button type="button" className={newCost.amountBasis === 'netto' ? 'is-active' : ''} onClick={() => setNewCost({ ...newCost, amountBasis: 'netto' })}>Netto</button>
                  <button type="button" className={newCost.amountBasis === 'brutto' ? 'is-active' : ''} onClick={() => setNewCost({ ...newCost, amountBasis: 'brutto' })}>Brutto</button>
                </div>
              </div>

              {newCost.amountBasis === 'brutto' && (
                <div className="finance-cost-sheet-field">
                  <label htmlFor="finance-cost-vat">Stawka VAT</label>
                  <div className="finance-cost-select-wrap">
                    <select id="finance-cost-vat" value={newCost.vatRate} onChange={(event) => setNewCost({ ...newCost, vatRate: event.target.value })}>
                      <option value="23">23%</option>
                      <option value="8">8%</option>
                      <option value="5">5%</option>
                      <option value="0">0%</option>
                    </select>
                    <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                  </div>
                </div>
              )}

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-cost-payer">Kto zapłacił</label>
                <div className="finance-cost-select-wrap">
                  <select id="finance-cost-payer" value={newCost.paidBy} onChange={(event) => setNewCost({ ...newCost, paidBy: event.target.value })}>
                    <option value={partnerOne}>{partnerOne}</option>
                    <option value={partnerTwo}>{partnerTwo}</option>
                  </select>
                  <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                </div>
              </div>

              <div className={`finance-cost-sheet-field${costFieldErrors.date ? ' has-error' : ''}`}>
                <label htmlFor="finance-cost-date">Data</label>
                <input id="finance-cost-date" type="date" value={newCost.date} onChange={(event) => {
                  setNewCost({ ...newCost, date: event.target.value })
                  setCostFieldErrors((current) => ({ ...current, date: undefined }))
                }} />
                {costFieldErrors.date && <small>{costFieldErrors.date}</small>}
              </div>

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-cost-description">Opis <span>opcjonalnie</span></label>
                <textarea id="finance-cost-description" rows="2" value={newCost.description} onChange={(event) => setNewCost({ ...newCost, description: event.target.value })} placeholder="Opis kosztu" />
              </div>

              {costFormError && <div className="finance-cost-sheet-error">{costFormError}</div>}
            </div>

            <div className="finance-cost-sheet-actions">
              <button type="button" className="finance-cost-sheet-cancel" onClick={() => !costSaving && setShowForm(false)} disabled={costSaving}>Anuluj</button>
              <button type="button" className="finance-cost-sheet-save" onClick={addCost} disabled={costSaving}>{costSaving ? 'Zapisuję…' : 'Dodaj koszt'}</button>
            </div>
          </div>
        </div>
      )}

      {costToast && <div className="finance-cost-toast" role="status">Dodano koszt</div>}

      <div className="detail-card finance-completed-card">
        <div className="finance-cost-header">
          <div>
            <h2 style={{ marginBottom: '4px' }}>Zakończone realizacje</h2>
            <span>Przychód w {monthTitle}</span>
          </div>
          <strong>{formatMoney(revenue)}</strong>
        </div>

        {completedJobsThisMonth.length === 0 ? (
          <div className="finance-completed-empty">
            Brak zakończonych robót w tym miesiącu.
          </div>
        ) : (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              marginTop: '12px',
            }}
          >
            {completedJobsThisMonth.map((job) => (
              <div
                key={job.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '12px',
                  padding: '12px 14px',
                  borderRadius: '14px',
                  background: '#f6f8fb',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <strong>{job.name}</strong>
                  <div
                    style={{
                      marginTop: '3px',
                      color: '#68758a',
                      overflowWrap: 'anywhere',
                    }}
                  >
                    {job.location}
                  </div>
                </div>
                <strong className="finance-completed-amount">
                  {formatMoney(calculateTotal(job))} <small>netto</small>
                </strong>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="detail-card finance-history-card">
        <button
          type="button"
          className="finance-history-toggle"
          onClick={() => setShowHistory((value) => !value)}
        >
          <div>
            <h2>Historia finansów</h2>
            <span>Wszystkie zapisane koszty — od najnowszych</span>
          </div>
          <ChevronRight className="finance-history-arrow" size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>

        {showHistory && (
          <div style={{ marginTop: '14px' }}>
            {costs.length === 0 ? (
              <div
                style={{
                  padding: '14px',
                  borderRadius: '12px',
                  background: '#f7f9fc',
                  color: '#68758a',
                }}
              >
                Brak zapisanych kosztów.
              </div>
            ) : (
              [...costs]
                .filter((cost) => cost.type !== 'revenue')
                .sort((a, b) =>
                  String(b.month || '').localeCompare(String(a.month || ''))
                )
                .map((cost) => (
                  <div
                    key={cost.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '90px 1fr auto',
                      gap: '10px',
                      alignItems: 'center',
                      padding: '11px 0',
                      borderBottom: '1px solid #edf0f4',
                    }}
                  >
                    <span style={{ color: '#68758a', fontSize: '13px' }}>
                      {cost.month
                        ? new Date(`${cost.month}T00:00:00`).toLocaleDateString('pl-PL')
                        : '—'}
                    </span>

                    <div style={{ minWidth: 0 }}>
                      <strong style={{ display: 'block' }}>
                        {cost.category || 'Inne'}
                      </strong>
                      <span
                        style={{
                          color: '#68758a',
                          fontSize: '13px',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {cost.description || `Zapłacił: ${cost.paidBy || '—'}`}
                      </span>
                    </div>

                    <div style={{ textAlign: 'right' }}>
                      <strong style={{ display: 'block', whiteSpace: 'nowrap' }}>
                        {formatMoney(Number(cost.netAmount ?? cost.amount ?? 0))}
                      </strong>
                      <span style={{ color: '#68758a', fontSize: '12px' }}>
                        {cost.paidBy || '—'}
                      </span>
                    </div>
                  </div>
                ))
            )}
          </div>
        )}
      </div>


{showForm && (
        <div
          className="finance-cost-sheet-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !costSaving) setShowForm(false)
          }}
        >
          <div
            className="finance-cost-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="finance-cost-sheet-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="finance-cost-sheet-handle" aria-hidden="true" />
            <div className="finance-cost-sheet-header">
              <div>
                <h2 id="finance-cost-sheet-title">Dodaj koszt</h2>
                <p>Wprowadź nowy wydatek w firmie</p>
              </div>
              <button
                type="button"
                className="finance-cost-sheet-close"
                onClick={() => !costSaving && setShowForm(false)}
                aria-label="Zamknij"
                disabled={costSaving}
              >
                <X size={20} strokeWidth={1.8} />
              </button>
            </div>

            <div className="finance-cost-sheet-fields">
              <div className={`finance-cost-sheet-field${costFieldErrors.category ? ' has-error' : ''}`}>
                <label htmlFor="finance-cost-category">Kategoria</label>
                <div className="finance-cost-select-wrap">
                  <select
                    id="finance-cost-category"
                    value={newCost.category}
                    onChange={(event) => {
                      setNewCost({ ...newCost, category: event.target.value })
                      setCostFieldErrors((current) => ({ ...current, category: undefined }))
                    }}
                  >
                    <option value="">Wybierz kategorię</option>
                    {safeCategoryOptions.map((category) => (
                      <option key={category.name} value={category.name}>{category.name}</option>
                    ))}
                  </select>
                  <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                </div>
                {costFieldErrors.category && <small>{costFieldErrors.category}</small>}
              </div>

              <div className={`finance-cost-sheet-field${costFieldErrors.amount ? ' has-error' : ''}`}>
                <label htmlFor="finance-cost-amount">Kwota</label>
                <div className="finance-cost-amount-wrap">
                  <input
                    id="finance-cost-amount"
                    type="text"
                    inputMode="decimal"
                    placeholder="0,00"
                    value={newCost.amount}
                    onChange={(event) => {
                      setNewCost({ ...newCost, amount: event.target.value })
                      setCostFieldErrors((current) => ({ ...current, amount: undefined }))
                    }}
                  />
                  <span>zł</span>
                </div>
                {costFieldErrors.amount && <small>{costFieldErrors.amount}</small>}
              </div>

              <div className="finance-cost-sheet-field">
                <label>Kwota jest</label>
                <div className="finance-cost-segmented">
                  <button
                    type="button"
                    className={newCost.amountBasis === 'netto' ? 'is-active' : ''}
                    onClick={() => setNewCost({ ...newCost, amountBasis: 'netto' })}
                  >
                    Netto
                  </button>
                  <button
                    type="button"
                    className={newCost.amountBasis === 'brutto' ? 'is-active' : ''}
                    onClick={() => setNewCost({ ...newCost, amountBasis: 'brutto' })}
                  >
                    Brutto
                  </button>
                </div>
              </div>

              {newCost.amountBasis === 'brutto' && (
                <div className="finance-cost-sheet-field">
                  <label htmlFor="finance-cost-vat">Stawka VAT</label>
                  <div className="finance-cost-select-wrap">
                    <select
                      id="finance-cost-vat"
                      value={newCost.vatRate}
                      onChange={(event) => setNewCost({ ...newCost, vatRate: event.target.value })}
                    >
                      <option value="23">23%</option>
                      <option value="8">8%</option>
                      <option value="5">5%</option>
                      <option value="0">0%</option>
                    </select>
                    <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                  </div>
                </div>
              )}

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-cost-payer">Kto zapłacił</label>
                <div className="finance-cost-select-wrap">
                  <select
                    id="finance-cost-payer"
                    value={newCost.paidBy}
                    onChange={(event) => setNewCost({ ...newCost, paidBy: event.target.value })}
                  >
                    <option value={partnerOne}>{partnerOne}</option>
                    <option value={partnerTwo}>{partnerTwo}</option>
                  </select>
                  <ChevronDown size={18} strokeWidth={1.8} aria-hidden="true" />
                </div>
              </div>

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-cost-date">Data</label>
                <input
                  id="finance-cost-date"
                  type="date"
                  value={newCost.date}
                  onChange={(event) => {
                    setNewCost({ ...newCost, date: event.target.value })
                    setCostFieldErrors((current) => ({ ...current, date: undefined }))
                  }}
                />
                {costFieldErrors.date && <small>{costFieldErrors.date}</small>}
              </div>

              <div className="finance-cost-sheet-field">
                <label htmlFor="finance-cost-description">Opis <span>opcjonalnie</span></label>
                <textarea
                  id="finance-cost-description"
                  rows="2"
                  value={newCost.description}
                  onChange={(event) => setNewCost({ ...newCost, description: event.target.value })}
                  placeholder="Opis kosztu"
                />
              </div>

              {costFormError && <div className="finance-cost-sheet-error">{costFormError}</div>}
            </div>

            <div className="finance-cost-sheet-actions">
              <button
                type="button"
                className="finance-cost-sheet-cancel"
                onClick={() => !costSaving && setShowForm(false)}
                disabled={costSaving}
              >
                Anuluj
              </button>
              <button
                type="button"
                className="finance-cost-sheet-save"
                onClick={addCost}
                disabled={costSaving}
              >
                {costSaving ? 'Zapisuję…' : 'Dodaj koszt'}
              </button>
            </div>
          </div>
        </div>
      )}

      {costToast && <div className="finance-cost-toast" role="status">Dodano koszt</div>}

      {editingCostId && (
          <div className="finance-cost-sheet-backdrop" role="presentation">
            <div className="finance-cost-sheet finance-cost-sheet-edit" role="dialog" aria-modal="true">
            <div className="cost-form-header">
              <span className="cost-form-header-icon cost-form-header-icon-edit" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  <path d="m13.5 6.5 4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
              </span>
              <div>
                <h3>Zmień koszt</h3>
                <p>Edytuj wybrany wydatek</p>
              </div>
            </div>

            <div className="cost-form-grid">
              <div className="cost-form-field">
                <label>Kategoria</label>
                <select
                  value={editCost.category}
                  onChange={(e) =>
                    setEditCost({ ...editCost, category: e.target.value })
                  }
                >
                  {safeCategoryOptions.map((category) => (
                    <option key={category.name} value={category.name}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="cost-form-field">
                <label>Kwota</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={editCost.amount}
                  onChange={(e) =>
                    setEditCost({ ...editCost, amount: e.target.value })
                  }
                />
              </div>

              <div className="cost-form-field">
                <label>Kto zapłacił</label>
                <select
                  value={editCost.paidBy}
                  onChange={(e) =>
                    setEditCost({ ...editCost, paidBy: e.target.value })
                  }
                >
                  <option value={partnerOne}>{partnerOne}</option>
                  <option value={partnerTwo}>{partnerTwo}</option>
                </select>
              </div>

              <div className="cost-form-field cost-form-field-wide">
                <label>Opis</label>
                <input
                  type="text"
                  value={editCost.description}
                  onChange={(e) =>
                    setEditCost({ ...editCost, description: e.target.value })
                  }
                />
              </div>

              <div className="cost-form-field">
                <label>Data</label>
                <input
                  type="date"
                  value={editCost.date}
                  onChange={(e) =>
                    setEditCost({ ...editCost, date: e.target.value })
                  }
                />
              </div>
            </div>

            <div className="cost-form-actions cost-form-actions-modern">
              <button className="cost-save-button" onClick={saveEditCost}>
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="m5 12 4.2 4.2L19 6.5" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>Zapisz zmiany</span>
              </button>
              <button className="cost-cancel-button" onClick={cancelEditCost}>
                Anuluj
              </button>
            </div>
          </div>
          </div>
        )}
      <div className="detail-card finance-year-summary">
        <div className="finance-cost-header">
          <div>
            <h2 style={{ marginBottom: '4px' }}>Podsumowanie {selectedYear}</h2>
            <span>Roczne zestawienie — kwoty z rozróżnieniem brutto i netto</span>
          </div>
        </div>

        <div
          className="finance-summary finance-year-summary-rows"
          style={{ marginTop: '12px', marginBottom: 0 }}
        >
          <div>
            <span>Przychód brutto</span>
            <strong>{formatMoney(yearRevenue)}</strong>
            <small>{formatCount(yearPayments.length, '1 płatność', `${yearPayments.length} płatności`)}</small>
          </div>

          <div>
            <span>Koszty netto</span>
            <strong>{formatMoney(yearCosts)}</strong>
            <small>{formatCount(yearCostsList.length, '1 wpis', `${yearCostsList.length} wpisy`, `${yearCostsList.length} wpisów`)}</small>
          </div>

          <div>
            <span>Zysk</span>
            <strong>{formatMoney(yearProfit)} <small className="finance-inline-unit">netto</small></strong>
            <small>Przychód netto minus koszty netto</small>
          </div>
        </div>

        <details className="finance-year-breakdown" style={{ marginTop: '18px', borderTop: '1px solid #e6edf5', paddingTop: '14px' }}>
          <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', cursor: 'pointer', fontWeight: 700, color: '#087fce', listStyle: 'none' }}>
            <span>Zobacz szczegółowe wyliczenie</span>
            <span aria-hidden="true">＋</span>
          </summary>
          <div style={{ display: 'grid', gap: '12px', marginTop: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline' }}>
              <span>Otrzymane wpłaty brutto</span><strong>{formatMoney(yearRevenue)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline' }}>
              <span>Przychód netto według faktur</span><strong>{formatMoney(yearRevenueNet)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline' }}>
              <span>Różnica brutto–netto</span><strong>{formatMoney(Math.max(0, yearRevenue - yearRevenueNet))}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline' }}>
              <span>Koszty netto</span><strong>{formatMoney(yearCosts)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline', borderTop: '1px solid #e6edf5', paddingTop: '12px', fontWeight: 800 }}>
              <span>Zysk po kosztach netto</span><strong>{formatMoney(yearProfit)}</strong>
            </div>
          </div>
          <div style={{ borderTop: '1px solid #e6edf5', paddingTop: '14px', marginTop: '4px' }}>
            <strong style={{ display: 'block', marginBottom: '12px' }}>Zysk na osobę — podział 50/50</strong>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
              <div style={{ background: '#f3f8fc', borderRadius: '12px', padding: '12px' }}>
                <span style={{ display: 'block', color: '#718096', fontSize: '13px', marginBottom: '5px' }}>{partnerOne}</span>
                <strong style={{ fontSize: '18px' }}>{formatMoney(yearPartnerOneShare)}</strong>
                <span style={{ display: 'block', color: '#718096', fontSize: '12px', marginTop: '8px' }}>Średnia miesięczna od pierwszej faktury</span>
                <strong style={{ display: 'block', fontSize: '15px', marginTop: '2px' }}>{formatMoney(lifetimePartnerOneMonthlyAverage)}</strong>
              </div>
              <div style={{ background: '#f3f8fc', borderRadius: '12px', padding: '12px' }}>
                <span style={{ display: 'block', color: '#718096', fontSize: '13px', marginBottom: '5px' }}>{partnerTwo}</span>
                <strong style={{ fontSize: '18px' }}>{formatMoney(yearPartnerTwoShare)}</strong>
                <span style={{ display: 'block', color: '#718096', fontSize: '12px', marginTop: '8px' }}>Średnia miesięczna od pierwszej faktury</span>
                <strong style={{ display: 'block', fontSize: '15px', marginTop: '2px' }}>{formatMoney(lifetimePartnerTwoMonthlyAverage)}</strong>
              </div>
            </div>
            <p style={{ margin: '10px 0 0', color: '#718096', fontSize: '12px', lineHeight: 1.5 }}>
              Kwoty roczne oznaczają połowę zysku wybranego roku. Średnia miesięczna jest liczona z łącznego zysku netto od daty wystawienia pierwszej faktury do bieżącego miesiąca. Wyrównanie kosztów zapłaconych przez wspólników jest rozliczane osobno.
            </p>
          </div>
          <p style={{ margin: '14px 0 0', color: '#718096', fontSize: '12px', lineHeight: 1.5 }}>
            Przychód brutto to faktycznie otrzymane wpłaty. Przychód netto jest ustalany z powiązanych faktur; dla starszych wpłat bez danych VAT aplikacja przyjmuje kwotę wpłaty jako netto. Koszty są sumowane z pola netto, jeśli jest dostępne, w przeciwnym razie z zapisanej kwoty. Różnica brutto–netto nie jest automatycznie wyliczeniem podatku VAT do zapłaty.
          </p>
        </details>
      </div>

    </div>
  )
}


/* =====================================================
   IKONA KOSZTU
   ===================================================== */

function CostIcon({ category }) {
  const normalized = String(category || '').toLowerCase()

  let type = 'other'

  if (normalized.includes('zus')) type = 'zus'
  else if (normalized.includes('podatek')) type = 'tax'
  else if (normalized.includes('paliw')) type = 'fuel'
  else if (normalized.includes('mater')) type = 'material'

  if (type === 'zus') {
    return (
      <span className="cost-icon cost-icon-zus" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M5 20h14M7 20V9h10v11M4 9h16M9 9V6h6v3M8 6h8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  }

  if (type === 'tax') {
    return (
      <span className="cost-icon cost-icon-tax" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M6 3.5h9l3 3V20.5H6z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M14.5 3.5v4h3.5M9 12h6M9 15.5h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  }

  if (type === 'fuel') {
    return (
      <span className="cost-icon cost-icon-fuel" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="M6 20V5.5A1.5 1.5 0 0 1 7.5 4h6A1.5 1.5 0 0 1 15 5.5V20M5 20h12M8 7h5M18 8v8.5a1.5 1.5 0 0 0 3 0V12l-2-2M18 7l2 2" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  }

  if (type === 'material') {
    return (
      <span className="cost-icon cost-icon-material" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="m4 8 8-4 8 4-8 4-8-4Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M4 8v8l8 4 8-4V8M12 12v8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
    )
  }

  return (
    <span className="cost-icon cost-icon-other" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <path d="M6 3.5h9l3 3V20.5H6z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M14.5 3.5v4h3.5M9 12h6M9 15.5h4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}


/* =====================================================
   USTAWIENIA
   ===================================================== */

function SettingsPage({
  settings,
  setSettings,
  authSession,
  authOrganizationId,
}) {

  const [editingRates, setEditingRates] = useState(false)

  const currentRates = settings.rates || {
    mb: 100,
    m2: 220,
    kg: 0,
  }

  const [draftRates, setDraftRates] = useState({
    mb: currentRates.mb ?? 0,
    m2: currentRates.m2 ?? 0,
    kg: currentRates.kg ?? 0,
  })

  const openRates = () => {
    setDraftRates({ ...currentRates })
    setEditingRates(true)
  }

  const saveRates = () => {
    const clean = (value) => {
      const normalized = String(value ?? '').replace(',', '.').trim()
      if (normalized === '') return ''
      const number = Number(normalized)
      return Number.isFinite(number) && number >= 0 ? String(number) : null
    }

    const mb = clean(draftRates.mb)
    const m2 = clean(draftRates.m2)
    const kg = clean(draftRates.kg)

    if (mb === null || m2 === null || kg === null) {
      showCustomAlert('Stawki muszą być liczbami większymi lub równymi 0.')
      return
    }

    setSettings({
      ...settings,
      rates: { mb, m2, kg },
    })
    setEditingRates(false)
  }

  const cancelRates = () => {
    setDraftRates({ ...currentRates })
    setEditingRates(false)
  }

  const company = {
    shortName: settings.company?.shortName || '',
    name: settings.company?.name || '',
    nip: settings.company?.nip || '',
    regon: settings.company?.regon || '',
    address: settings.company?.address || '',
    email: settings.company?.email || '',
    bankAccount: settings.company?.bankAccount || '',
  }

  const [showCompany, setShowCompany] = useState(false)
  const [editingCompany, setEditingCompany] = useState(false)
  const [draftCompany, setDraftCompany] = useState({ ...company })

  const openCompanyEdit = () => {
    setDraftCompany({ ...company })
    setEditingCompany(true)
  }

  const saveCompany = async () => {
    if (!draftCompany.name.trim()) {
      showCustomAlert('Podaj nazwę firmy.')
      return
    }

    const nextCompany = {
      shortName: draftCompany.shortName?.trim() || draftCompany.name.trim(),
      name: draftCompany.name.trim(),
      nip: draftCompany.nip.trim(),
      regon: draftCompany.regon.trim(),
      address: draftCompany.address.trim(),
      email: draftCompany.email.trim(),
      bankAccount: draftCompany.bankAccount?.trim() || '',
    }

    if (authSession) {
      try {
        const { data: organization, error: organizationError } = await supabase
          .from('organizations')
          .select('id')
          .maybeSingle()

        if (organizationError) throw organizationError
        if (!organization?.id) throw new Error('Nie znaleziono organizacji użytkownika.')

        const { error: updateError } = await supabase
          .from('organizations')
          .update({
            name: nextCompany.name,
            short_name: nextCompany.shortName,
            nip: nextCompany.nip || null,
            regon: nextCompany.regon || null,
            address: nextCompany.address || null,
            email: nextCompany.email || null,
            bank_account: nextCompany.bankAccount || null,
          })
          .eq('id', organization.id)

        if (updateError) throw updateError
      } catch (error) {
        console.error('Nie udało się zapisać danych firmy w Supabase:', error)
        await showCustomAlert('Nie udało się zapisać danych firmy. Spróbuj ponownie.')
        return
      }
    }

    setSettings({
      ...settings,
      company: nextCompany,
    })

    setEditingCompany(false)
  }

  const cancelCompanyEdit = () => {
    setDraftCompany({ ...company })
    setEditingCompany(false)
  }

  const [showBackup, setShowBackup] = useState(false)
  const [backupInputKey, setBackupInputKey] = useState(0)

  const defaultCategories = [
    { name: 'ZUS', enabled: true },
    { name: 'Podatek', enabled: true },
    { name: 'Inne', enabled: true },
  ]

  const categories = Array.isArray(settings.categories) && settings.categories.length > 0
    ? settings.categories
    : defaultCategories

  const [showCategories, setShowCategories] = useState(false)

  const toggleCategory = (name) => {
    const current = categories.find((category) => category.name === name)
    if (!current) return

    const enabledCount = categories.filter((category) => category.enabled !== false).length

    if (current.enabled !== false && enabledCount <= 1) {
      showCustomAlert('Musi pozostać przynajmniej jedna aktywna kategoria.')
      return
    }

    setSettings({
      ...settings,
      categories: categories.map((category) =>
        category.name === name
          ? { ...category, enabled: !category.enabled }
          : category
      ),
    })
  }

  const exportBackup = async () => {
    try {
      const [remoteJobs, remoteDeletedJobs, remoteOffers, remoteInvoices, remoteFinance, remoteJobPayments, remotePartnerSettlements, remotePartnerTransfers, remoteProfitDistributions, remoteClients, generalRemindersResult] = await Promise.all([
        getJobs(),
        getDeletedJobs(),
        getOffers(),
        getInvoices(),
        getFinance(),
        getAllJobPayments(),
        getPartnerSettlements(),
        getPartnerTransfers(),
        getProfitDistributions(),
        getClients(),
        supabase
          .from('general_reminders')
          .select('*')
          .order('done', { ascending: true })
          .order('date', { ascending: true, nullsFirst: false })
          .order('created_at', { ascending: false }),
      ])

      if (generalRemindersResult.error) throw generalRemindersResult.error

      const backup = {
        app: 'Moja Firma',
        backupVersion: 5,
        createdAt: new Date().toISOString(),
        settings,
        jobs: [
          ...(Array.isArray(remoteJobs) ? remoteJobs : []),
          ...(Array.isArray(remoteDeletedJobs) ? remoteDeletedJobs : []),
        ],
        offers: Array.isArray(remoteOffers) ? remoteOffers : [],
        clients: Array.isArray(remoteClients) ? remoteClients : [],
        invoices: Array.isArray(remoteInvoices) ? remoteInvoices : [],
        finance: Array.isArray(remoteFinance) ? remoteFinance : [],
        generalReminders: Array.isArray(generalRemindersResult.data) ? generalRemindersResult.data : [],
        jobPayments: Array.isArray(remoteJobPayments) ? remoteJobPayments : [],
        partnerSettlements: Array.isArray(remotePartnerSettlements) ? remotePartnerSettlements : [],
        partnerTransfers: Array.isArray(remotePartnerTransfers) ? remotePartnerTransfers : [],
        profitDistributions: Array.isArray(remoteProfitDistributions) ? remoteProfitDistributions : [],
        note: 'Kopia zawiera dane aplikacji, klientów, płatności, podziały zysku i rozliczenia wspólników. Zdjęcia i dokumenty pozostają w Supabase Storage.',
      }

      const blob = new Blob(
        [JSON.stringify(backup, null, 2)],
        { type: 'application/json;charset=utf-8' }
      )

      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const date = getTodayString()

      link.href = url
      link.download = `moja-firma-backup-${date}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)

      showCustomAlert('Kopia zapasowa została utworzona.')
    } catch (error) {
      console.error('Nie udało się utworzyć kopii zapasowej:', error)
      showCustomAlert('Nie udało się utworzyć kopii zapasowej. Sprawdź połączenie z bazą.')
    }
  }

  const importBackup = async (event) => {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    let writesStarted = false
    try {
      const raw = await file.text()
      const backup = JSON.parse(raw)

      if (
        !backup ||
        !['Moja Firma', 'Aeroinstal'].includes(backup.app) ||
        ![1, 2, 3, 4, 5].includes(backup.backupVersion) ||
        !Array.isArray(backup.jobs) ||
        !Array.isArray(backup.finance) ||
        !backup.settings
      ) {
        throw new Error('Nieprawidłowy format kopii.')
      }

      // Validate the entire backup before the first database write. This is
      // a preflight guard, not a transaction: the import remains an upsert merge.
      const collectionFields = [
        ['jobs', backup.jobs],
        ['finance', backup.finance],
        ['offers', backup.offers],
        ['clients', backup.clients],
        ['invoices', backup.invoices],
        ['jobPayments', backup.jobPayments],
        ['partnerSettlements', backup.partnerSettlements],
        ['partnerTransfers', backup.partnerTransfers],
        ['profitDistributions', backup.profitDistributions],
        ['generalReminders', backup.generalReminders],
      ]

      for (const [field, rows] of collectionFields) {
        if (rows != null && !Array.isArray(rows)) {
          throw new Error(`Nieprawidłowa sekcja „${field}” w kopii zapasowej.`)
        }
        if (!Array.isArray(rows)) continue

        const ids = new Set()
        for (const [index, row] of rows.entries()) {
          if (!row || typeof row !== 'object' || Array.isArray(row) || typeof row.id !== 'string' || !row.id.trim()) {
            throw new Error(`Nieprawidłowy rekord ${index + 1} w sekcji „${field}”. Kopia nie została zaimportowana.`)
          }
          if (ids.has(row.id)) {
            throw new Error(`Powielone ID „${row.id}” w sekcji „${field}”. Kopia nie została zaimportowana.`)
          }
          ids.add(row.id)
        }
      }

      for (const [index, item] of backup.finance.entries()) {
        if (!Number.isFinite(Number(item.amount)) || !item.month || !['income', 'expense'].includes(item.type)) {
          throw new Error(`Nieprawidłowy wpis finansowy nr ${index + 1}. Kopia nie została zaimportowana.`)
        }
      }

      if (!authOrganizationId) {
        const organizationError = new Error('Nie udało się ustalić aktywnej firmy.')
        organizationError.code = 'BACKUP_ORGANIZATION_REQUIRED'
        throw organizationError
      }

      const confirmed = window.confirm(
        'Przywrócić dane z tej kopii? To scalenie danych: rekordy o tych samych ID mogą zostać zaktualizowane. Operacja nie usuwa rekordów nieobecnych w kopii i nie obejmuje plików ze Storage. Przed kontynuacją upewnij się, że masz aktualną kopię bieżących danych.'
      )

      if (!confirmed) {
        setBackupInputKey((value) => value + 1)
        return
      }

      writesStarted = true
      const jobsRows = backup.jobs.map((job) => ({
        id: job.id,
        name: job.name,
        location: job.location || null,
        status: job.status || (job.completed ? 'Zakończone' : 'W toku'),
        progress: Number(job.progress || 0),
        completed: Boolean(job.completed),
        completed_at: job.completedAt || null,
        invoice_number: job.invoiceNumber || null,
        invoice_date: job.invoiceDate || null,
        invoice_amount: job.invoiceAmount == null ? null : Number(job.invoiceAmount),
        payment_due_date: job.paymentDueDate || null,
        paid_at: job.paidAt || null,
        quantity_mb: Number(job.quantities?.mb || 0),
        quantity_m2: Number(job.quantities?.m2 || 0),
        quantity_kg: Number(job.quantities?.kg || 0),
        rate_mb: Number(job.rates?.mb || 0),
        rate_m2: Number(job.rates?.m2 || 0),
        rate_kg: Number(job.rates?.kg || 0),
        documents: job.documents || { material: null, assembly: null },
        notes: Array.isArray(job.notes) ? job.notes : [],
        photos: Array.isArray(job.photos) ? job.photos : [],
        main_photo: job.mainPhoto || null,
        deleted_at: job.deletedAt || null,
      }))

      if (jobsRows.length > 0) {
        const { error: jobsError } = await supabase
          .from('jobs')
          .upsert(jobsRows, { onConflict: 'id' })

        if (jobsError) {
          throw jobsError
        }
      }

      // Keep foreign-key parents ahead of dependent offers and invoices.
      const clientRows = (backup.clients || []).map((item) => ({
        id: item.id,
        organization_id: authOrganizationId,
        name: item.name || '',
        nip: item.nip || null,
        address: item.address || null,
        contact_name: item.contactName || null,
        phone: item.phone || null,
        email: item.email || null,
        notes: item.notes || null,
        short_name: item.shortName || null,
        created_at: item.createdAt || undefined,
        updated_at: item.updatedAt || undefined,
      }))

      if (clientRows.length > 0) {
        const { error: clientError } = await supabase
          .from('clients')
          .upsert(clientRows, { onConflict: 'id' })
        if (clientError) throw clientError
      }

      const offerRows = (backup.offers || []).map((offer) => ({
        id: offer.id,
        organization_id: authOrganizationId,
        client_id: offer.clientId || null,
        offer_number: offer.offerNumber || null,
        name: offer.name || '',
        location: offer.location || null,
        status: offer.status || 'Nowa',
        valid_until: offer.validUntil || null,
        quantity_mb: Number(offer.quantities?.mb || 0),
        quantity_m2: Number(offer.quantities?.m2 || 0),
        quantity_kg: Number(offer.quantities?.kg || 0),
        rate_mb: Number(offer.rates?.mb || 0),
        rate_m2: Number(offer.rates?.m2 || 0),
        rate_kg: Number(offer.rates?.kg || 0),
        scope: offer.scope || null,
        notes: offer.notes || null,
        total: Number(offer.total || 0),
        source_job_id: offer.sourceJobId || null,
        converted_job_id: offer.convertedJobId || null,
        created_at: offer.createdAt || undefined,
        updated_at: offer.updatedAt || undefined,
      }))

      if (offerRows.length > 0) {
        const { error: offerError } = await supabase
          .from('offers')
          .upsert(offerRows, { onConflict: 'id' })

        if (offerError) throw offerError
      }

      const invoiceRows = (backup.invoices || []).map((item) => ({
        id: item.id,
        organization_id: authOrganizationId,
        job_id: item.jobId || null,
        client_id: item.clientId || null,
        invoice_number: item.invoiceNumber || '',
        issue_date: item.issueDate || getTodayString(),
        sale_date: item.saleDate || null,
        due_date: item.dueDate || null,
        status: item.status || 'Do wystawienia',
        payment_method: item.paymentMethod || 'Przelew',
        currency: item.currency || 'PLN',
        net_amount: Number(item.netAmount || 0),
        vat_amount: Number(item.vatAmount || 0),
        gross_amount: Number(item.grossAmount || 0),
        paid_amount: Number(item.paidAmount || 0),
        vat_settled_amount: Number(item.vatSettledAmount || 0),
        items: Array.isArray(item.items) ? item.items : [],
        notes: item.notes || null,
        ksef_status: item.ksefStatus || null,
        ksef_number: item.ksefNumber || null,
        ksef_id: item.ksefId || null,
        ksef_sent_at: item.ksefSentAt || null,
        ksef_error: item.ksefError || null,
        created_at: item.createdAt || undefined,
        updated_at: item.updatedAt || undefined,
      }))

      if (invoiceRows.length > 0) {
        const { error: invoiceError } = await supabase
          .from('invoices')
          .upsert(invoiceRows, { onConflict: 'id' })
        if (invoiceError) throw invoiceError
      }

      const financeRows = backup.finance.map((item) => ({
        id: item.id,
        type: item.type,
        amount: Number(item.amount || 0),
        category: item.category || null,
        month: item.month,
        description: item.description || null,
        paid_by: item.paidBy || null,
        created_at: item.createdAt || undefined,
      }))

      if (financeRows.length > 0) {
        const { error: financeError } = await supabase
          .from('finance')
          .upsert(financeRows, { onConflict: 'id' })

        if (financeError) {
          throw financeError
        }
      }

      const paymentRows = (backup.jobPayments || []).map((item) => ({
        id: item.id,
        job_id: item.jobId,
        invoice_id: item.invoiceId || null,
        amount: Number(item.amount || 0),
        paid_at: item.paidAt || getTodayString(),
        note: item.note || null,
        created_at: item.createdAt || undefined,
      }))

      if (paymentRows.length > 0) {
        const { error: paymentError } = await supabase
          .from('job_payments')
          .upsert(paymentRows, { onConflict: 'id' })
        if (paymentError) throw paymentError
      }

      const settlementRows = (backup.partnerSettlements || []).map((item) => ({
        id: item.id,
        month: item.month,
        profit: Number(item.profit || 0),
        lukasz_share: Number(item.lukaszShare || 0),
        pawel_share: Number(item.pawelShare || 0),
        lukasz_paid: Number(item.lukaszPaid || 0),
        pawel_paid: Number(item.pawelPaid || 0),
        closed: Boolean(item.closed),
        closed_at: item.closedAt || null,
        note: item.note || null,
        created_at: item.createdAt || undefined,
        updated_at: item.updatedAt || undefined,
      }))

      if (settlementRows.length > 0) {
        const { error: settlementError } = await supabase
          .from('partner_settlements')
          .upsert(settlementRows, { onConflict: 'id' })
        if (settlementError) throw settlementError
      }

      const transferRows = (backup.partnerTransfers || []).map((item) => ({
        id: item.id,
        settlement_id: item.settlementId || null,
        transfer_date: item.transferDate || getTodayString(),
        from_person: item.fromPerson,
        to_person: item.toPerson,
        amount: Number(item.amount || 0),
        note: item.note || null,
        created_at: item.createdAt || undefined,
      }))

      if (transferRows.length > 0) {
        const { error: transferError } = await supabase
          .from('partner_transfers')
          .upsert(transferRows, { onConflict: 'id' })
        if (transferError) throw transferError
      }

      const profitDistributionRows = (backup.profitDistributions || []).map((item) => ({
        id: item.id,
        organization_id: authOrganizationId,
        distribution_date: item.distributionDate || getTodayString(),
        received_net: Number(item.receivedNet || 0),
        costs_net: Number(item.costsNet || 0),
        profit: Number(item.profit || 0),
        lukasz_share: Number(item.lukaszShare || 0),
        pawel_share: Number(item.pawelShare || 0),
        payment_ids: Array.isArray(item.paymentIds) ? item.paymentIds : [],
        cost_ids: Array.isArray(item.costIds) ? item.costIds : [],
        note: item.note || null,
        created_at: item.createdAt || undefined,
      }))

      if (profitDistributionRows.length > 0) {
        const { error: profitDistributionError } = await supabase
          .from('profit_distributions')
          .upsert(profitDistributionRows, { onConflict: 'id' })

        if (profitDistributionError) throw profitDistributionError
      }

      if (Array.isArray(backup.generalReminders) && backup.generalReminders.length > 0) {
        const reminderRows = backup.generalReminders.map((item) => ({
          id: item.id,
          text: item.text || '',
          date: item.date || null,
          time: item.time || null,
          done: Boolean(item.done),
          created_at: item.createdAt || item.created_at || undefined,
        }))

        const { error: reminderError } = await supabase
          .from('general_reminders')
          .upsert(reminderRows, { onConflict: 'id' })

        if (reminderError) throw reminderError
      }

      localStorage.setItem(
        'moja_firma_settings',
        JSON.stringify(backup.settings)
      )

      showCustomAlert('Kopia została przywrócona. Aplikacja zostanie odświeżona.')
      window.location.reload()
    } catch (error) {
      console.error('Nie udało się przywrócić kopii:', error)
      const message = error?.code === 'BACKUP_ORGANIZATION_REQUIRED'
        ? 'Nie udało się ustalić aktywnej firmy. Zaloguj się ponownie i spróbuj jeszcze raz.'
        : writesStarted
          ? 'Import został przerwany. Część danych mogła już zostać przywrócona. Sprawdź dane przed ponowną próbą.'
          : 'Nie udało się przywrócić kopii. Sprawdź format pliku i połączenie z bazą.'
      showCustomAlert(message)
      setBackupInputKey((value) => value + 1)
    }
  }

  return (
    <>
      <div className="page-heading settings-page-heading">
        <div>
          <div className="small-label">AEROINSTAL</div>
          <h1>Ustawienia</h1>
        </div>
      </div>

      <div className="settings-list settings-page">
        <div className="settings-item settings-item-locked settings-section-user">
          <div>
            <span>👤 Użytkownik</span>
            {authSession ? (
              <>
                <div className="settings-locked-info">
                  <strong>{authSession.user?.user_metadata?.display_name || authSession.user?.email || 'Zalogowany użytkownik'}</strong>
                </div>
                <div className="settings-locked-note">
                  {authSession.user?.email || 'Konto firmowe'}
                </div>
              </>
            ) : (
              <>
                <div className="settings-locked-info">
                  <strong>Zalogowany użytkownik</strong>
                </div>
                <div className="settings-locked-note">
                  Konto firmowe
                </div>
              </>
            )}
          </div>
          <span className="settings-lock-icon">{authSession ? '🔐' : '📱'}</span>
        </div>

        {authSession && (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '-4px' }}>
            <button
              type="button"
              className="back-button"
              onClick={async () => {
                await supabase.auth.signOut()
                window.location.reload()
              }}
            >
              Wyloguj się
            </button>
          </div>
        )}

        {authSession && <AccountPasswordSettings />}

        <TeamSettings authSession={authSession} />

        <div
          className="settings-item settings-section-row"
          style={{ cursor: 'pointer' }}
          onClick={() => setShowCompany(!showCompany)}
        >
          <div>
            <span>🏢 Firma</span>
            {!showCompany && (
              <div style={{ marginTop: '5px', fontSize: '13px', opacity: 0.7 }}>
                {company.shortName || 'Twoja firma'}
              </div>
            )}
          </div>
          <span>{showCompany ? '⌄' : '›'}</span>
        </div>

        {showCompany && (
          <div className="detail-card settings-detail-card">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '10px',
              }}
            >
              <h2 style={{ margin: 0 }}>Dane firmy</h2>

              {!editingCompany && (
                <button
                  className="edit-button"
                  onClick={openCompanyEdit}
                >
                  Zmień
                </button>
              )}
            </div>

            {editingCompany ? (
              <div
                style={{
                  display: 'grid',
                  gap: '10px',
                  marginTop: '14px',
                }}
              >
                {[
                  ['shortName', 'Nazwa skrócona'],
                  ['name', 'Pełna nazwa firmy'],
                  ['nip', 'NIP'],
                  ['regon', 'REGON'],
                  ['address', 'Adres'],
                  ['email', 'E-mail'],
                  ['bankAccount', 'Numer rachunku bankowego'],
                ].map(([key, label]) => (
                  <label
                    key={key}
                    style={{
                      display: 'grid',
                      gap: '5px',
                    }}
                  >
                    <strong>{label}</strong>
                    <input
                      className="note-text-input"
                      type={key === 'email' ? 'email' : 'text'}
                      value={draftCompany[key] || ''}
                      onChange={(e) =>
                        setDraftCompany({
                          ...draftCompany,
                          [key]: e.target.value,
                        })
                      }
                    />
                  </label>
                ))}

                <div className="settings-form-actions"
                  style={{
                    display: 'flex',
                    gap: '10px',
                    marginTop: '4px',
                    flexWrap: 'wrap',
                  }}
                >
                  <button
                    className="save-button"
                    onClick={saveCompany}
                  >
                    Zapisz
                  </button>

                  <button
                    className="back-button"
                    onClick={cancelCompanyEdit}
                  >
                    Anuluj
                  </button>
                </div>
              </div>
            ) : (
              <div
                style={{
                  lineHeight: 1.8,
                  marginTop: '14px',
                }}
              >
                <div><strong>{company.shortName || 'Twoja firma'}</strong></div>
                <div style={{ marginTop: '4px' }}>Pełna nazwa: {company.name || '—'}</div>
                <div>NIP: {company.nip || '—'}</div>
                <div>REGON: {company.regon || '—'}</div>
                <div>{company.address || '—'}</div>
                <div>E-mail: {company.email || '—'}</div>
                <div>Rachunek: {company.bankAccount || '—'}</div>
              </div>
            )}
          </div>
        )}

        <div
          className="settings-item"
          style={{ cursor: 'pointer' }}
          onClick={openRates}
        >
          <div>
            <span>💰 Domyślne stawki</span>
            {!editingRates && (
              <div style={{ marginTop: '5px', fontSize: '13px', opacity: 0.7 }}>
                MB: {currentRates.mb || '—'} zł · m²: {currentRates.m2 || '—'} zł · kg: {currentRates.kg || '—'} zł
              </div>
            )}
          </div>
          {!editingRates && <span>›</span>}
        </div>

        {editingRates && (
          <div className="detail-card">
            <h2>Domyślne stawki</h2>

            <div style={{ display: 'grid', gap: '10px', marginTop: '14px' }}>
              {[
                ['mb', 'MB', 'zł / mb'],
                ['m2', 'm²', 'zł / m²'],
                ['kg', 'kg', 'zł / kg'],
              ].map(([key, label, unit]) => (
                <label
                  key={key}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 120px',
                    gap: '10px',
                    alignItems: 'center',
                  }}
                >
                  <span>
                    <strong>{label}</strong>
                    <small style={{ display: 'block', opacity: 0.6 }}>
                      {unit}
                    </small>
                  </span>
                  <input
                    className="note-text-input"
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    value={draftRates[key]}
                    onChange={(e) =>
                      setDraftRates({
                        ...draftRates,
                        [key]: e.target.value,
                      })
                    }
                  />
                </label>
              ))}
            </div>

            <div
              style={{
                marginTop: '12px',
                fontSize: '13px',
                opacity: 0.65,
              }}
            >
              Te stawki będą automatycznie podpowiadane przy dodawaniu nowej realizacje.
            </div>

            <div className="settings-form-actions" style={{ display: 'flex', gap: '10px', marginTop: '14px' }}>
              <button className="save-button" onClick={saveRates}>Zapisz stawki</button>
              <button className="back-button" onClick={cancelRates}>Anuluj</button>
            </div>
          </div>
        )}

        <div
          className="settings-item"
          style={{ cursor: 'pointer' }}
          onClick={() => setShowCategories(!showCategories)}
        >
          <div>
            <span>📊 Kategorie kosztów</span>
            {!showCategories && (
              <div style={{ marginTop: '5px', fontSize: '13px', opacity: 0.7 }}>
                ZUS, Podatek, Inne
              </div>
            )}
          </div>
          <span>{showCategories ? '⌄' : '›'}</span>
        </div>

        {showCategories && (
          <div className="detail-card settings-detail-card">
            <h2>Kategorie kosztów</h2>

            <div style={{ fontSize: '13px', opacity: 0.7, lineHeight: 1.6 }}>
              Wybierz, które kategorie mają być dostępne przy dodawaniu kosztów.
              Istniejące koszty nie zostaną usunięte po wyłączeniu kategorii.
            </div>

            <div style={{ display: 'grid', gap: '10px', marginTop: '14px' }}>
              {categories.map((category) => (
                <div
                  key={category.name}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '12px 0',
                    borderBottom: '1px solid rgba(0,0,0,0.08)',
                  }}
                >
                  <strong>{category.name}</strong>

                  <button
                    type="button"
                    className={category.enabled !== false ? 'save-button' : 'back-button'}
                    onClick={() => toggleCategory(category.name)}
                    style={{ minWidth: '105px' }}
                  >
                    {category.enabled !== false ? 'Aktywna' : 'Wyłączona'}
                  </button>
                </div>
              ))}
            </div>

            <div style={{ marginTop: '12px', fontSize: '12px', opacity: 0.55 }}>
              Kategorie są zgodne z obecnym modułem finansowym. Paliwo nie jest kategorią kosztu.
            </div>
          </div>
        )}

        <div
          className="settings-item"
          style={{ cursor: 'pointer' }}
          onClick={() => setShowBackup(!showBackup)}
        >
          <div>
            <span>💾 Kopia zapasowa</span>
            {!showBackup && (
              <div style={{ marginTop: '5px', fontSize: '13px', opacity: 0.7 }}>
                Eksport i przywracanie danych
              </div>
            )}
          </div>
          <span>{showBackup ? '⌄' : '›'}</span>
        </div>

        {showBackup && (
          <div className="detail-card settings-detail-card">
            <h2>Kopia zapasowa</h2>

            <div style={{ fontSize: '13px', opacity: 0.7, lineHeight: 1.6 }}>
              Kopia zapisuje ustawienia, realizacje, finanse oraz informacje o zdjęciach
              i dokumentach. Same pliki pozostają bezpiecznie w Supabase Storage.
            </div>

            <div className="settings-backup-actions"
              style={{
                display: 'grid',
                gap: '10px',
                marginTop: '14px',
              }}
            >
              <button
                className="save-button"
                onClick={exportBackup}
              >
                ↓ Eksportuj kopię
              </button>

              <label
                className="back-button"
                style={{
                  display: 'block',
                  textAlign: 'center',
                  cursor: 'pointer',
                }}
              >
                ↑ Przywróć z kopii
                <input
                  key={backupInputKey}
                  type="file"
                  accept=".json,application/json"
                  onChange={importBackup}
                  hidden
                />
              </label>
            </div>

            <div
              style={{
                marginTop: '12px',
                fontSize: '12px',
                opacity: 0.55,
              }}
            >
              Zalecam robić kopię po większych zmianach w aplikacji.
            </div>
          </div>
        )}
      </div>

      <AppDialogHost />
    </>
  )
}


function TeamsSettings({ organizationId, members, canManage }) {
  const [teams, setTeams] = useState([])
  const [teamMembers, setTeamMembers] = useState([])
  const [teamName, setTeamName] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')

  const loadTeams = async () => {
    setLoading(true)
    try {
      const [{ data: teamRows, error: teamError }, { data: memberRows, error: memberError }] = await Promise.all([
        supabase.from('teams').select('id,name,organization_id,created_at').order('created_at', { ascending: true }),
        supabase.from('team_members').select('team_id,user_id').order('created_at', { ascending: true }),
      ])
      if (teamError) throw teamError
      if (memberError) throw memberError
      setTeams(teamRows || [])
      setTeamMembers(memberRows || [])
    } catch (error) {
      console.error('Nie udało się wczytać ekip:', error)
      await showCustomAlert('Nie udało się wczytać ekip.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (organizationId) loadTeams()
  }, [organizationId])

  const createTeam = async (event) => {
    event.preventDefault()
    const name = teamName.trim()
    if (!name || !organizationId || !canManage) return

    setSaving(true)
    try {
      const { data, error } = await supabase
        .from('teams')
        .insert({ organization_id: organizationId, name })
        .select('id,name,organization_id,created_at')
        .single()
      if (error) throw error
      setTeams((current) => [...current, data])
      setTeamName('')
    } catch (error) {
      console.error('Nie udało się utworzyć ekipy:', error)
      await showCustomAlert('Nie udało się utworzyć ekipy.')
    } finally {
      setSaving(false)
    }
  }

  const toggleMember = async (teamId, userId, checked) => {
    if (!canManage) return
    try {
      if (checked) {
        const { error } = await supabase
          .from('team_members')
          .insert({ team_id: teamId, organization_id: organizationId, user_id: userId })
        if (error && error.code !== '23505') throw error
        setTeamMembers((current) => (
          current.some((item) => item.team_id === teamId && String(item.user_id) === String(userId))
            ? current
            : [...current, { team_id: teamId, user_id: userId }]
        ))
      } else {
        const { error } = await supabase
          .from('team_members')
          .delete()
          .eq('team_id', teamId)
          .eq('user_id', userId)
        if (error) throw error
        setTeamMembers((current) => current.filter(
          (item) => !(item.team_id === teamId && String(item.user_id) === String(userId))
        ))
      }
    } catch (error) {
      console.error('Nie udało się zmienić składu ekipy:', error)
      await showCustomAlert('Nie udało się zmienić składu ekipy.')
    }
  }

  const deleteTeam = async (team) => {
    if (!canManage) return
    const confirmed = await showCustomConfirm(`Usunąć ekipę „${team.name}”?`)
    if (!confirmed) return
    try {
      const { error } = await supabase.from('teams').delete().eq('id', team.id)
      if (error) throw error
      setTeams((current) => current.filter((item) => item.id !== team.id))
      setTeamMembers((current) => current.filter((item) => item.team_id !== team.id))
    } catch (error) {
      console.error('Nie udało się usunąć ekipy:', error)
      await showCustomAlert('Nie udało się usunąć ekipy.')
    }
  }

  if (!organizationId) return null

  return (
    <div style={{ marginTop: '20px', paddingTop: '18px', borderTop: '1px solid rgba(0,0,0,0.08)' }}>
      <strong>👷 Ekipy</strong>
      <div style={{ marginTop: '5px', fontSize: '13px', opacity: 0.7, lineHeight: 1.5 }}>
        Twórz stałe zespoły, np. „Ekipa 1” = Łukasz + Paweł. Później całą ekipę będzie można przypisać jednym kliknięciem do roboty.
      </div>

      {canManage && (
        <form onSubmit={createTeam} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px', marginTop: '12px' }}>
          <input
            value={teamName}
            onChange={(event) => setTeamName(event.target.value)}
            placeholder="Nazwa ekipy, np. Ekipa 1"
            style={settingsInputStyle}
          />
          <button className="save-button" type="submit" disabled={saving || !teamName.trim()}>
            {saving ? '...' : 'Dodaj'}
          </button>
        </form>
      )}

      {loading && <div style={{ marginTop: '12px', fontSize: '13px', opacity: 0.65 }}>Wczytywanie ekip…</div>}

      {!loading && teams.length === 0 && (
        <div style={{ marginTop: '12px', fontSize: '13px', opacity: 0.65 }}>
          Nie masz jeszcze żadnej ekipy.
        </div>
      )}

      {!loading && teams.map((team) => {
        const ids = teamMembers
          .filter((item) => item.team_id === team.id)
          .map((item) => String(item.user_id))

        return (
          <div key={team.id} style={{ marginTop: '12px', padding: '12px', border: '1px solid #dce7f1', borderRadius: '12px', background: '#f8fbfe' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center' }}>
              <div>
                <strong>{team.name}</strong>
                <div style={{ fontSize: '12px', opacity: 0.65, marginTop: 3 }}>
                  {ids.length} {ids.length === 1 ? 'osoba' : 'osoby'} w ekipie
                </div>
              </div>
              {canManage && (
                <button type="button" className="back-button" onClick={() => deleteTeam(team)}>
                  Usuń
                </button>
              )}
            </div>

            <div style={{ display: 'grid', gap: '7px', marginTop: '10px' }}>
              {(members || []).map((member) => {
                const checked = ids.includes(String(member.user_id))
                return (
                  <label key={member.user_id} style={{ display: 'flex', alignItems: 'center', gap: '9px', padding: '8px 9px', borderRadius: '9px', background: checked ? '#eaf5ff' : '#fff', border: checked ? '1px solid #8bc7f4' : '1px solid #e1e8ef', cursor: canManage ? 'pointer' : 'default' }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={!canManage}
                      onChange={(event) => toggleMember(team.id, member.user_id, event.target.checked)}
                      style={{ width: '17px', height: '17px' }}
                    />
                    <span style={{ fontWeight: 650 }}>
                      {member.display_name || member.email || 'Pracownik'}
                    </span>
                  </label>
                )
              })}
            </div>
          </div>
        )
      })}
    </div>
  )
}


function TeamSettings({ authSession }) {
  const [members, setMembers] = useState([])
  const [invitations, setInvitations] = useState([])
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('employee')
  const [showTeam, setShowTeam] = useState(false)
  const [editingRateId, setEditingRateId] = useState(null)
  const [editingRateValue, setEditingRateValue] = useState('')

  const currentUserId = authSession?.user?.id

  const loadTeam = async () => {
    setLoading(true)
    try {
      const [{ data: memberRows, error: memberError }, { data: inviteRows, error: inviteError }] = await Promise.all([
        supabase.from('organization_members').select('user_id,organization_id,role,display_name,email,created_at').order('created_at', { ascending: true }),
        supabase.from('organization_invitations').select('id,email,role,status,expires_at,created_at').order('created_at', { ascending: false }),
      ])
      if (memberError) throw memberError
      if (inviteError) throw inviteError
      setMembers(memberRows || [])
      setInvitations(inviteRows || [])
    } catch (error) {
      console.error('Nie udało się wczytać zespołu:', error)
      await showCustomAlert('Nie udało się wczytać listy pracowników.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (!authSession) return
    loadTeam()
  }, [authSession?.user?.id])

  const currentMember = members.find((member) => member.user_id === currentUserId)
  const canManage = currentMember?.role === 'owner' || currentMember?.role === 'admin'

  const sendInvite = async (event) => {
    event.preventDefault()
    const cleanEmail = email.trim().toLowerCase()
    if (!cleanEmail || !cleanEmail.includes('@')) {
      await showCustomAlert('Podaj prawidłowy adres e-mail pracownika.')
      return
    }

    setSending(true)
    try {
      const { data, error } = await supabase.functions.invoke('organization-invitations', {
        body: { action: 'send', email: cleanEmail, role },
      })
      if (error) throw error
      if (data?.error) throw new Error(data.error)
      setEmail('')
      await loadTeam()
      await showCustomAlert(
        data?.existingUser
          ? 'To konto już istniało. Użytkownik został dodany do firmy i może zalogować się swoim dotychczasowym kontem.'
          : 'Zaproszenie zostało wysłane.'
      )
    } catch (error) {
      console.error('Nie udało się wysłać zaproszenia:', error)
      await showCustomAlert(error?.message || 'Nie udało się wysłać zaproszenia.')
    } finally {
      setSending(false)
    }
  }

  const changeRole = async (member, nextRole) => {
    if (member.user_id === currentUserId || member.role === 'owner') return
    try {
      const { error } = await supabase
        .from('organization_members')
        .update({ role: nextRole })
        .eq('user_id', member.user_id)
      if (error) throw error
      await loadTeam()
    } catch (error) {
      console.error('Nie udało się zmienić roli:', error)
      await showCustomAlert('Nie udało się zmienić roli pracownika.')
    }
  }

  const saveHourlyRate = async (member) => {
    const rate = Number(String(editingRateValue ?? '').replace(',', '.').trim())
    if (!Number.isFinite(rate) || rate < 0) {
      await showCustomAlert('Stawka godzinowa musi być liczbą większą lub równą 0.')
      return
    }
    try {
      const { error } = await supabase
        .from('organization_members')
        .update({ hourly_rate: rate })
        .eq('user_id', member.user_id)
      if (error) throw error
      setMembers((current) => current.map((item) =>
        item.user_id === member.user_id ? { ...item, hourly_rate: rate } : item
      ))
      setEditingRateId(null)
      setEditingRateValue('')
    } catch (error) {
      console.error('Nie udało się zapisać stawki godzinowej:', error)
      await showCustomAlert('Nie udało się zapisać stawki godzinowej.')
    }
  }

  const removeMember = async (member) => {
    if (member.user_id === currentUserId || member.role === 'owner') return
    const confirmed = await showCustomConfirm(
      `Usunąć użytkownika ${member.email || member.display_name || 'pracownika'} z firmy?`
    )
    if (!confirmed) return

    try {
      const { error } = await supabase
        .from('organization_members')
        .delete()
        .eq('user_id', member.user_id)
      if (error) throw error
      await loadTeam()
    } catch (error) {
      console.error('Nie udało się usunąć pracownika:', error)
      await showCustomAlert('Nie udało się usunąć pracownika.')
    }
  }

  const revokeInvite = async (invite) => {
    if (invite.status !== 'pending') return
    const confirmed = await showCustomConfirm(`Anulować zaproszenie dla ${invite.email}?`)
    if (!confirmed) return

    try {
      const { error } = await supabase
        .from('organization_invitations')
        .update({ status: 'revoked' })
        .eq('id', invite.id)
      if (error) throw error
      await loadTeam()
    } catch (error) {
      console.error('Nie udało się anulować zaproszenia:', error)
      await showCustomAlert('Nie udało się anulować zaproszenia.')
    }
  }

  if (!authSession) return null

  return (
    <>
      <div
        className="settings-item settings-section-row"
        style={{ cursor: 'pointer' }}
        onClick={() => setShowTeam(!showTeam)}
      >
        <div>
          <span>👥 Pracownicy i dostęp</span>
          {!showTeam && (
            <div style={{ marginTop: '5px', fontSize: '13px', opacity: 0.7 }}>
              {members.length} {members.length === 1 ? 'użytkownik' : 'użytkowników'}
            </div>
          )}
        </div>
        <span>{showTeam ? '⌄' : '›'}</span>
      </div>

      {showTeam && (
        <div className="detail-card settings-detail-card">
          <h2>Pracownicy i dostęp</h2>
          <div style={{ fontSize: '13px', opacity: 0.7, lineHeight: 1.6 }}>
            Dodawaj pracowników do swojej firmy i określaj, czy mają dostęp administratora, czy tylko dostęp pracownika.
          </div>

          <TeamsSettings
            organizationId={currentMember?.organization_id}
            members={members}
            canManage={canManage}
          />

          {canManage && (
            <form onSubmit={sendInvite} style={{ display: 'grid', gap: '10px', marginTop: '16px' }}>
              <strong>Dodaj pracownika</strong>
              <input
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                type="email"
                placeholder="pracownik@firma.pl"
                style={settingsInputStyle}
              />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '10px' }}>
                <select value={role} onChange={(event) => setRole(event.target.value)} style={settingsInputStyle}>
                  <option value="employee">Pracownik</option>
                  <option value="admin">Administrator</option>
                </select>
                <button className="save-button" type="submit" disabled={sending}>
                  {sending ? 'Wysyłanie…' : 'Wyślij zaproszenie'}
                </button>
              </div>
            </form>
          )}

          <div style={{ display: 'grid', gap: '10px', marginTop: '18px' }}>
            <strong>Zespół</strong>
            {loading && <div style={{ fontSize: '13px', opacity: 0.65 }}>Wczytywanie…</div>}
            {!loading && members.map((member) => (
              <div key={member.user_id} style={teamRowStyle}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <strong>{member.display_name || member.email || 'Użytkownik'}</strong>
                  <div style={{ fontSize: '12px', opacity: 0.65, marginTop: 3 }}>
                    {member.email || 'Brak e-maila'} · {member.role === 'owner' ? 'Właściciel' : member.role === 'admin' ? 'Administrator' : 'Pracownik'}
                  </div>
                  <div style={{ marginTop: '7px', fontSize: '13px', fontWeight: 700, color: '#35516f' }}>
                    Stawka: {formatMoney(Number(member.hourly_rate || 0))} / godz.
                  </div>
                </div>
                {canManage && (
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {editingRateId === member.user_id ? (
                      <>
                        <input
                          value={editingRateValue}
                          onChange={(event) => setEditingRateValue(event.target.value)}
                          inputMode="decimal"
                          placeholder="zł/godz."
                          style={{ ...settingsInputStyle, minHeight: '38px', width: '105px' }}
                        />
                        <button type="button" className="save-button" onClick={() => saveHourlyRate(member)}>Zapisz</button>
                        <button type="button" className="back-button" onClick={() => { setEditingRateId(null); setEditingRateValue('') }}>Anuluj</button>
                      </>
                    ) : (
                      <button type="button" className="back-button" onClick={() => {
                        setEditingRateId(member.user_id)
                        setEditingRateValue(String(member.hourly_rate ?? 0))
                      }}>Stawka</button>
                    )}
                    {member.user_id !== currentUserId && member.role !== 'owner' && (
                      <>
                        <select
                          value={member.role}
                          onChange={(event) => changeRole(member, event.target.value)}
                          style={{ ...settingsInputStyle, minHeight: '38px', padding: '7px 10px', width: 'auto' }}
                        >
                          <option value="employee">Pracownik</option>
                          <option value="admin">Administrator</option>
                        </select>
                        <button type="button" className="back-button" onClick={() => removeMember(member)}>
                          Usuń
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>

          {canManage && (
            <div style={{ display: 'grid', gap: '10px', marginTop: '18px' }}>
              <strong>Zaproszenia</strong>
              {invitations.length === 0 && (
                <div style={{ fontSize: '13px', opacity: 0.65 }}>Brak zaproszeń.</div>
              )}
              {invitations.map((invite) => (
                <div key={invite.id} style={teamRowStyle}>
                  <div>
                    <strong>{invite.email}</strong>
                    <div style={{ fontSize: '12px', opacity: 0.65, marginTop: 3 }}>
                      {invite.role === 'admin' ? 'Administrator' : 'Pracownik'} · {invite.status === 'pending' ? 'Oczekuje' : invite.status === 'accepted' ? 'Zaakceptowane' : invite.status === 'revoked' ? 'Anulowane' : 'Wygasłe'}
                    </div>
                  </div>
                  {invite.status === 'pending' && (
                    <button type="button" className="back-button" onClick={() => revokeInvite(invite)}>
                      Anuluj
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: '14px', fontSize: '12px', opacity: 0.55, lineHeight: 1.5 }}>
            Właściciel ma pełny dostęp. Administrator zarządza pracownikami, ale nie może przejąć właścicielstwa. Pracownik nie zarządza kontami ani ustawieniami firmy.
          </div>
        </div>
      )}
    </>
  )
}

const settingsInputStyle = {
  width: '100%',
  minHeight: '46px',
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: '12px',
  border: '1px solid #d7e1eb',
  background: '#f8fbfe',
  color: '#12234f',
  fontSize: '14px',
}

const teamRowStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '12px',
  padding: '12px 0',
  borderBottom: '1px solid rgba(0,0,0,0.07)',
}

/* =====================================================
   TERMINARZ
   ===================================================== */


function CalendarPage({ jobs = [], organizationId, organizationMembers = [], onOpenJob, onUpdateJob }) {
  const makeDate = (value) => new Date(String(value) + 'T00:00:00')
  const toDateString = (date) => {
    const y = date.getFullYear()
    const m = String(date.getMonth() + 1).padStart(2, '0')
    const d = String(date.getDate()).padStart(2, '0')
    return y + '-' + m + '-' + d
  }
  const addDays = (date, amount) => {
    const next = new Date(date)
    next.setDate(next.getDate() + amount)
    return next
  }
  const getMonthStart = (date) => new Date(date.getFullYear(), date.getMonth(), 1)
  const getMonday = (date) => {
    const result = new Date(date)
    result.setHours(0, 0, 0, 0)
    const day = result.getDay()
    result.setDate(result.getDate() + (day === 0 ? -6 : 1 - day))
    return result
  }
  const getRange = (job) => {
    const startValue = job.plannedStartDate || job.plannedEndDate
    const endValue = job.plannedEndDate || job.plannedStartDate
    if (!startValue || !endValue) return null
    const start = makeDate(startValue)
    const end = makeDate(endValue)
    return start <= end ? { start, end } : { start: end, end: start }
  }

  const today = toDateString(new Date())
  const [monthCursor, setMonthCursor] = useState(() => getMonthStart(new Date()))
  const [selectedDate, setSelectedDate] = useState(today)
  const [plans, setPlans] = useState([])
  const [loadError, setLoadError] = useState('')
  const [calendarExclusions, setCalendarExclusions] = useState([])
  const [showForm, setShowForm] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savingEdit, setSavingEdit] = useState(false)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveToast, setSaveToast] = useState(false)
  const [formErrors, setFormErrors] = useState({})
  const [type, setType] = useState('job')
  const [jobId, setJobId] = useState('')
  const [userId, setUserId] = useState('')
  const [startDate, setStartDate] = useState(today)
  const [endDate, setEndDate] = useState(today)
  const [multiDay, setMultiDay] = useState(false)
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [hoursWorked, setHoursWorked] = useState('')
  const [minutesWorked, setMinutesWorked] = useState('')
  const [editingPlan, setEditingPlan] = useState(null)
  const [editHours, setEditHours] = useState('')
  const [editMinutes, setEditMinutes] = useState('')
  const [editNote, setEditNote] = useState('')
  const [editJobId, setEditJobId] = useState('')
  const [editUserId, setEditUserId] = useState('')
  const [draggedJobId, setDraggedJobId] = useState(null)
  const [movingJobId, setMovingJobId] = useState(null)

  const gridStart = getMonday(getMonthStart(monthCursor))
  const fullCalendarDays = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i))
  const showSixRows = fullCalendarDays.slice(35).some((day) => day.getMonth() === monthCursor.getMonth())
  const calendarDays = fullCalendarDays.slice(0, showSixRows ? 42 : 35)
  const gridEnd = addDays(gridStart, calendarDays.length - 1)
  const monthTitle = monthCursor.toLocaleDateString('pl-PL', { month: 'long', year: 'numeric' })
  const selectedPlans = plans.filter((plan) => String(plan.plan_date) === String(selectedDate))
  const selectedDay = makeDate(selectedDate)
  const selectedJobs = jobs.filter((job) => {
    const range = getRange(job)
    if (!range) return false
    const excluded = calendarExclusions.some(
      (item) =>
        String(item.job_id) === String(job.id) &&
        String(item.excluded_date) === String(selectedDate)
    )
    return selectedDay >= range.start && selectedDay <= range.end && !excluded
  })

  const loadPlans = async () => {
    // Terminarz może być używany również w trybie anonimowego urządzenia.
    // Lista planów jest zwracana przez zabezpieczone RPC na podstawie bieżącej
    // sesji, więc brak lokalnie ustawionego organizationId nie może blokować
    // odczytu godzin.
    const loadRpcPlans = async () => {
      const { data, error } = await supabase.rpc('list_calendar_plans', {
        p_start_date: toDateString(gridStart),
        p_end_date: toDateString(gridEnd),
      })

      if (!error) return { data: data || [], error: null }

      await new Promise((resolve) => window.setTimeout(resolve, 180))

      const retry = await supabase.rpc('list_calendar_plans', {
        p_start_date: toDateString(gridStart),
        p_end_date: toDateString(gridEnd),
      })

      return { data: retry.data || [], error: retry.error || error }
    }

    const { data: rpcPlans, error: rpcError } = await loadRpcPlans()

    let directPlans = []
    let directError = null
    let directLoaded = false

    // Bezpośredni SELECT jest dodatkowym źródłem, gdy mamy identyfikator
    // organizacji. Pusty wynik jest prawidłowy, ale pominięty SELECT nie jest
    // dowodem, że terminarz jest pusty.
    if (organizationId) {
      const direct = await supabase
        .from('calendar_plans')
        .select('*')
        .eq('organization_id', organizationId)
        .gte('plan_date', toDateString(gridStart))
        .lte('plan_date', toDateString(gridEnd))
        .order('plan_date', { ascending: true })

      directPlans = direct.data || []
      directError = direct.error || null
      directLoaded = !direct.error
    }

    // Jeśli żadne źródło nie zwróciło wiarygodnego wyniku, zachowujemy ostatni
    // poprawny stan zamiast wyświetlać pusty terminarz.
    if (rpcError && !directLoaded) {
      console.error('Nie udało się wczytać terminarza:', rpcError, directError)
      setLoadError('Nie udało się wczytać terminarza. Zapisane godziny nie zostały usunięte. Sprawdź połączenie i spróbuj ponownie.')
      return
    }

    const mergedPlans = new Map()
    ;[...(rpcError ? [] : (rpcPlans || [])), ...(directLoaded ? directPlans : [])].forEach((plan) => {
      if (plan?.id) mergedPlans.set(String(plan.id), plan)
    })
    setPlans(Array.from(mergedPlans.values()))
    setLoadError('')

    if (!organizationId) {
      setCalendarExclusions([])
      return
    }

    const { data: exclusions, error: exclusionsError } = await supabase.rpc('list_calendar_job_exclusions', {
      p_organization_id: organizationId,
      p_start_date: toDateString(gridStart),
      p_end_date: toDateString(gridEnd),
    })

    if (exclusionsError) {
      console.error('Nie udało się wczytać wykluczonych dni realizacji:', exclusionsError)
      setCalendarExclusions([])
    } else {
      setCalendarExclusions(exclusions || [])
    }
  }

  useEffect(() => {
    void loadPlans()

    const refresh = () => { void loadPlans() }
    window.addEventListener('focus', refresh)
    document.addEventListener('visibilitychange', refresh)

    return () => {
      window.removeEventListener('focus', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [organizationId, gridStart.getTime()])

  const getMemberName = (id) => {
    if (!id) return 'Cała ekipa'
    const member = organizationMembers.find((item) => String(item.user_id) === String(id))
    return member?.display_name || member?.email || 'Pracownik'
  }

  const planIcon = {
    job: '🏗️',
    vacation: '🏖️',
    sick: '🤒',
    day_off: '🛌',
    delegation: '🚗',
    other: '📌',
  }

  const getDayPlans = (date) =>
    plans.filter((plan) => String(plan.plan_date) === String(date))

  const getJobDayHours = (jobId, date) =>
    getDayPlans(date)
      .filter((plan) => plan.plan_type === 'job' && String(plan.job_id) === String(jobId))
      .reduce((sum, plan) => sum + Math.max(0, Number(plan.hours_worked || 0)), 0)

  const getDayJobs = (date) => {
    const day = makeDate(date)
    return jobs.filter((job) => {
      const range = getRange(job)
      if (!range || day < range.start || day > range.end) return false
      return !calendarExclusions.some(
        (item) =>
          String(item.job_id) === String(job.id) &&
          String(item.excluded_date) === String(date)
      )
    })
  }

  const openFormForDay = (date) => {
    setSaveMessage('')
    setFormErrors({})
    setSaving(false)
    setSelectedDate(date)
    setStartDate(date)
    setEndDate(date)
    setMultiDay(false)
    setType('job')
    setJobId('')
    setUserId('')
    setTitle('')
    setNote('')
    setHoursWorked('')
    setMinutesWorked('')
    setShowForm(true)
  }

  useEffect(() => {
    const handlePopState = () => {
      setShowForm(false)
      closeEditPlan()
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const setQuickHours = (value) => {
    setHoursWorked(String(value))
    setMinutesWorked('0')
    setFormErrors((current) => ({ ...current, time: '' }))
  }

  const savePlan = async (event) => {
    event.preventDefault()
    setSaveMessage('')

    const errors = {}

    // Nie blokujemy zapisu na podstawie lokalnego organizationId:
    // w trybie urządzenia może on nie zdążyć się ustawić, mimo że sesja
    // jest prawidłowa. RPC create_calendar_plan ustala firmę po stronie
    // bazy przez private.current_organization_id() i zwraca właściwy błąd,
    // jeśli sesja rzeczywiście nie ma przypisanej organizacji.
    if (!startDate) {
      errors.startDate = 'Wybierz datę rozpoczęcia.'
    }
    if (multiDay && !endDate) {
      errors.endDate = 'Wybierz datę zakończenia.'
    }

    const effectiveEndDate = multiDay ? endDate : startDate
    const start = startDate ? makeDate(startDate) : null
    const end = effectiveEndDate ? makeDate(effectiveEndDate) : null

    if (start && end && start > end) {
      errors.endDate = 'Data końcowa nie może być wcześniejsza od początkowej.'
    }
    if (type === 'job' && !jobId) {
      errors.jobId = 'Wybierz robotę.'
    }
    // Dzień wolny może dotyczyć całej ekipy (user_id = null).
    // Pozostałe nieobecności nadal wymagają wskazania konkretnej osoby.
    if (type !== 'job' && type !== 'day_off' && !userId) {
      errors.userId = 'Wybierz pracownika.'
    }

    const workedHoursValue = type === 'job'
      ? workedHoursToDecimal(hoursWorked, minutesWorked)
      : null

    if (type === 'job') {
      if ((hoursWorked !== '' || minutesWorked !== '') && workedHoursValue === null) {
        errors.time = 'Podaj prawidłowy czas: godziny 0–24 i minuty 0–59. Przy 24 godzinach minuty muszą być 0.'
      } else if (workedHoursValue === null || workedHoursValue <= 0) {
        errors.time = 'Czas pracy musi być większy od 0.'
      }
    }

    if (Object.keys(errors).length > 0) {
      setFormErrors(errors)
      return
    }

    setFormErrors({})

    const selectedJob = jobs.find((job) => String(job.id) === String(jobId))
    const finalTitle = type === 'job'
      ? (selectedJob?.name || 'Robota')
      : (title.trim() || ({
          vacation: 'Urlop',
          sick: 'Chorobowe',
          day_off: 'Dzień wolny',
          delegation: 'Delegacja',
          other: 'Inne',
        }[type] || 'Plan'))

    const rows = []
    for (let date = new Date(start); date <= end; date = addDays(date, 1)) {
      rows.push({
        user_id: userId || null,
        job_id: type === 'job' ? jobId : null,
        plan_type: type,
        plan_date: toDateString(date),
        title: finalTitle,
        note: note.trim() || null,
        hours_worked: workedHoursValue,
      })
    }

    setSaving(true)
    try {
      // Jedno wywołanie RPC zapisuje cały zakres w jednej transakcji.
      // Jeśli dowolny dzień nie przejdzie walidacji, baza wycofa całą operację.
      const { data, error } = await supabase.rpc('create_calendar_plans_batch', {
        p_rows: rows,
      })
      if (error) throw error
      if (!Array.isArray(data) || data.length !== rows.length) {
        throw new Error('Baza nie potwierdziła zapisu wszystkich dni.')
      }
      const savedRows = data

      setPlans((current) => {
        const withoutSaved = current.filter(
          (item) => !savedRows.some((saved) => String(saved.id) === String(item.id))
        )
        return [...withoutSaved, ...savedRows].sort((a, b) =>
          String(a.plan_date).localeCompare(String(b.plan_date))
        )
      })

      await loadPlans()
      setShowForm(false)
      setSaveToast(true)
      window.setTimeout(() => setSaveToast(false), 2000)
      setTitle('')
      setNote('')
      setHoursWorked('')
      setMinutesWorked('')
      setFormErrors({})
    } catch (error) {
      console.error('Nie udało się zapisać planu:', error)
      setSaveMessage(error?.message || 'Nie udało się zapisać planu.')
    } finally {
      setSaving(false)
    }
  }

  const openEditPlan = (plan) => {
    setSavingEdit(false)
    const time = splitWorkedHours(plan.hours_worked)
    setEditingPlan(plan)
    setEditHours(time.hours)
    setEditMinutes(time.minutes)
    setEditNote(plan.note || '')
    setEditJobId(plan.plan_type === 'job' ? String(plan.job_id || '') : '')
    setEditUserId(String(plan.user_id || ''))
  }

  const closeEditPlan = () => {
    setEditingPlan(null)
    setEditHours('')
    setEditMinutes('')
    setEditNote('')
    setEditJobId('')
    setEditUserId('')
  }

  const saveEditedPlan = async (event) => {
    event.preventDefault()
    if (!editingPlan) return

    const workedHoursValue = workedHoursToDecimal(editHours, editMinutes)
    if ((editHours !== '' || editMinutes !== '') && workedHoursValue === null) {
      await showCustomAlert('Podaj prawidłowy czas: godziny 0–24 i minuty 0–59. Przy 24 godzinach minuty muszą być 0.')
      return
    }
    if (editingPlan.plan_type === 'job') {
      if (!editJobId) {
        await showCustomAlert('Wybierz robotę.')
        return
      }

      const selectedEditJob = jobs.find((job) => String(job.id) === String(editJobId))
      if (!selectedEditJob || normalizeJobStage(selectedEditJob) !== 'W toku') {
        await showCustomAlert('Możesz przypisać godziny tylko do roboty, która jest aktualnie w realizacji.')
        return
      }

      if (workedHoursValue === null || workedHoursValue <= 0) {
        await showCustomAlert('Czas pracy musi być większy od 0.')
        return
      }
    }

    setSavingEdit(true)
    try {
      const { data, error } = await supabase.rpc('update_calendar_plan_details', {
        p_plan_id: editingPlan.id,
        p_job_id: editingPlan.plan_type === 'job' ? editJobId : null,
        p_user_id: editUserId || null,
        p_hours_worked: workedHoursValue,
        p_note: editNote.trim() || null,
      })

      if (error) throw error
      if (!data) throw new Error('Baza nie zwróciła zmienionego wpisu.')

      setPlans((current) =>
        current.map((plan) =>
          String(plan.id) === String(editingPlan.id) ? data : plan
        )
      )

      closeEditPlan()
      await showCustomAlert('Wpis został zaktualizowany.')
    } catch (error) {
      console.error('Nie udało się edytować wpisu:', error)
      await showCustomAlert(error?.message || 'Nie udało się zaktualizować wpisu.')
    } finally {
      setSavingEdit(false)
    }
  }

  const removeDayPlans = async (date, dayPlans) => {
    if (!dayPlans.length) return

    const confirmed = window.confirm(
      `Usunąć wszystkie wpisy z ${formatDate(date)}?\n\nZostanie usuniętych ${dayPlans.length} ${dayPlans.length === 1 ? '1 wpis' : dayPlans.length + ' wpisów'} z tego dnia. Tej operacji nie można cofnąć.`
    )
    if (!confirmed) return

    try {
      const { data: deletedCount, error } = await supabase.rpc('delete_calendar_day', {
        p_plan_date: date,
      })

      if (error) throw error
      if (Number(deletedCount) !== dayPlans.length) {
        throw new Error(`Baza usunęła ${Number(deletedCount) || 0} z ${dayPlans.length} wpisów. Odświeżam terminarz.`)
      }

      const ids = new Set(dayPlans.map((plan) => String(plan.id)))
      setPlans((current) => current.filter((plan) => !ids.has(String(plan.id))))
    } catch (error) {
      console.error('Nie udało się usunąć planu dnia:', error, { expected: dayPlans.length })
      await showCustomAlert(error?.message || 'Nie udało się usunąć wszystkich wpisów z tego dnia.')
    } finally {
      await loadPlans()
    }
  }

  const removePlan = async (plan) => {
    const confirmed = window.confirm(
      `Usunąć wpis „${plan.title || 'bez nazwy'}” z ${formatDate(String(plan.plan_date))}?`
    )
    if (!confirmed) return

    try {
      const { data: deleted, error } = await supabase.rpc('delete_calendar_plan', {
        p_plan_id: plan.id,
      })

      if (error) throw error
      if (deleted !== true) {
        throw new Error('Baza nie potwierdziła usunięcia wpisu. Sprawdź, czy nadal należy on do Twojej firmy.')
      }

      setPlans((current) => current.filter((item) => String(item.id) !== String(plan.id)))
    } catch (error) {
      console.error('Nie udało się usunąć wpisu:', error, { planId: plan.id })
      await showCustomAlert(error?.message || 'Nie udało się usunąć wpisu.')
    } finally {
      await loadPlans()
    }
  }

  const removeJobDayFromCalendar = async (job, date) => {
    if (!job?.id || !date) return

    const confirmed = window.confirm(
      `Usunąć ten dzień realizacji „${job.name || 'bez nazwy'}” z kalendarza?\n\nRealizacja pozostanie zapisana, ale ten dzień przestanie być widoczny w terminarzu.`
    )
    if (!confirmed) return

    setMovingJobId(job.id + ':' + date)
    try {
      const { data: deleted, error } = await supabase.rpc('delete_calendar_job_day', {
        p_organization_id: organizationId,
        p_job_id: job.id,
        p_excluded_date: date,
      })

      if (error) throw error
      if (deleted !== true) {
        throw new Error('Baza nie potwierdziła usunięcia dnia z terminarza.')
      }

      // RPC robi operację atomowo: zapisuje wykluczenie i usuwa ręczne
      // godziny tej roboty z tego dnia.
      setPlans((current) =>
        current.filter(
          (plan) =>
            !(
              String(plan.plan_date) === String(date) &&
              plan.plan_type === 'job' &&
              String(plan.job_id) === String(job.id)
            )
        )
      )

      setCalendarExclusions((current) => {
        if (current.some(
          (item) =>
            String(item.job_id) === String(job.id) &&
            String(item.excluded_date) === String(date)
        )) {
          return current
        }
        return [...current, { job_id: job.id, excluded_date: date }]
      })
    } catch (error) {
      console.error('Nie udało się usunąć dnia realizacji:', error, { jobId: job.id, date })
      await showCustomAlert(error?.message || 'Nie udało się usunąć tego dnia z kalendarza.')
    } finally {
      setMovingJobId(null)
      await loadPlans()
    }
  }

  const moveJob = async (job, targetDate) => {
    const range = getRange(job)
    if (!range || !onUpdateJob) return

    const duration = Math.round((range.end.getTime() - range.start.getTime()) / 86400000)
    setMovingJobId(job.id)
    try {
      await onUpdateJob({
        ...job,
        plannedStartDate: targetDate,
        plannedEndDate: toDateString(addDays(makeDate(targetDate), duration)),
      })
    } finally {
      setMovingJobId(null)
    }
  }

  const changeMonth = (amount) => {
    setMonthCursor((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1))
  }

  const goToday = () => {
    const now = new Date()
    const date = toDateString(now)
    setMonthCursor(getMonthStart(now))
    setSelectedDate(date)
  }

  const isCurrentMonth = monthCursor.getFullYear() === new Date().getFullYear() && monthCursor.getMonth() === new Date().getMonth()
  const monthPlans = plans.filter((plan) => String(plan.plan_date || '').startsWith(toDateString(monthCursor).slice(0, 7)))
  const monthJobDates = calendarDays
    .filter((day) => day.getMonth() === monthCursor.getMonth())
    .map((day) => toDateString(day))
    .filter((date) => getDayJobs(date).length > 0)
  const monthWorkDates = new Set([
    ...monthPlans.filter((plan) => plan.plan_type === 'job').map((plan) => String(plan.plan_date)),
    ...monthJobDates,
  ])
  const monthHours = monthPlans.reduce((sum, plan) => sum + (Number(plan.hours_worked) || 0), 0)
  const monthVacationDates = new Set(
    monthPlans.filter((plan) => plan.plan_type === 'vacation').map((plan) => String(plan.plan_date))
  )
  const selectedDateLabel = selectedDay.toLocaleDateString('pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  const selectedDateTitle = selectedDateLabel.charAt(0).toUpperCase() + selectedDateLabel.slice(1)

  const getPlanIcon = (planType) => {
    if (planType === 'job') return HardHat
    if (planType === 'vacation') return Briefcase
    return Pencil
  }

  return (
    <div className="calendar-page">
      <div className="calendar-page-header">
        <div className="small-label">AEROINSTAL</div>
        <h1>Terminarz</h1>
        <p>Dni pracy i godziny ekipy</p>
      </div>

      <div className="calendar-card">
        {loadError && (
          <div role="alert" style={{ marginBottom: '14px', padding: '12px 14px', borderRadius: '10px', border: '1px solid #e7b8b8', background: '#fff4f4', color: '#8a2525', fontSize: '13px', lineHeight: 1.5 }}>
            {loadError}
            <button type="button" onClick={() => void loadPlans()} style={{ marginLeft: '8px', padding: '4px 8px', borderRadius: '6px', border: '1px solid currentColor', background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
              Spróbuj ponownie
            </button>
          </div>
        )}
        <div className="calendar-month-nav">
          <button type="button" onClick={() => changeMonth(-1)} className="calendar-month-nav-button" aria-label="Poprzedni miesiąc">
            <ChevronLeft size={20} strokeWidth={1.75} />
          </button>

          <div className="calendar-month-heading">
            <strong>{monthTitle}</strong>
            {!isCurrentMonth && (
              <button type="button" onClick={goToday} className="calendar-today-button">
                Dzisiaj
              </button>
            )}
          </div>

          <button type="button" onClick={() => changeMonth(1)} className="calendar-month-nav-button" aria-label="Następny miesiąc">
            <ChevronRight size={20} strokeWidth={1.75} />
          </button>
        </div>

        <div className="calendar-month-summary">
          <div><span>Dni pracy</span><strong>{formatDisplayNumber(monthWorkDates.size)}</strong></div>
          <div><span>Godziny</span><strong>{formatWorkedHours(monthHours) || '0 h'}</strong></div>
          <div><span>Urlop</span><strong>{formatDisplayNumber(monthVacationDates.size)}</strong></div>
        </div>

        <div className="calendar-weekdays">
          {['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb', 'Nd'].map((dayName) => (
            <div key={dayName}>{dayName}</div>
          ))}
        </div>

        <div className="calendar-grid">
          {calendarDays.map((day) => {
            const date = toDateString(day)
            const dayPlans = getDayPlans(date)
            const dayJobs = getDayJobs(date)
            const current = day.getMonth() === monthCursor.getMonth()
            const todayCell = date === today
            const selected = date === selectedDate
            const markers = current ? [
              dayJobs.length > 0 ? 'job' : null,
              dayPlans.some((plan) => plan.plan_type === 'vacation') ? 'vacation' : null,
              dayPlans.some((plan) => !['vacation', 'job'].includes(plan.plan_type)) ? 'other' : null,
              dayPlans.some((plan) => plan.hours_worked != null && Number(plan.hours_worked) > 0) ? 'hours' : null,
            ].filter(Boolean) : []
            const visibleMarkers = markers.slice(0, 3)
            const extraMarkers = Math.max(0, markers.length - 3)

            return (
              <button
                key={date}
                type="button"
                onClick={() => setSelectedDate(date)}
                className={[
                  'calendar-day-cell',
                  !current ? 'is-other-month' : '',
                  todayCell ? 'is-today' : '',
                  selected ? 'is-selected' : '',
                ].filter(Boolean).join(' ')}
                aria-label={date}
              >
                <span className="calendar-day-number">{day.getDate()}</span>
                {current && (
                  <span className="calendar-day-markers">
                    {visibleMarkers.map((marker) => (
                      <i key={marker} className={'calendar-dot calendar-dot-' + marker} />
                    ))}
                    {extraMarkers > 0 && <span className="calendar-extra-markers">+{extraMarkers}</span>}
                  </span>
                )}
              </button>
            )
          })}
        </div>

        <div className="calendar-legend">
          <span><i className="calendar-dot calendar-dot-job" /> robota</span>
          <span><i className="calendar-dot calendar-dot-vacation" /> urlop</span>
          <span><i className="calendar-dot calendar-dot-other" /> inne</span>
          <span><i className="calendar-dot calendar-dot-hours" /> godziny</span>
        </div>
      </div>

      <div className="calendar-selected-card">
        <div className="calendar-selected-header">
          <div>
            <div className="small-label">WYBRANY DZIEŃ</div>
            <strong>{selectedDateTitle}</strong>
          </div>
          <button type="button" onClick={() => openFormForDay(selectedDate)} className="calendar-add-button" aria-label="Dodaj dzień">
            <Plus size={20} strokeWidth={1.75} />
          </button>
        </div>

        {selectedPlans.length === 0 && selectedJobs.length === 0 && (
          <div className="calendar-empty-day">
            <span>Brak wpisów tego dnia</span>
            <button type="button" onClick={() => openFormForDay(selectedDate)}>+ Dodaj dzień</button>
          </div>
        )}

        {selectedPlans.length > 0 && (
          <div className="calendar-plan-list">
            {selectedPlans.map((plan) => {
              const PlanIcon = getPlanIcon(plan.plan_type)
              return (
                <div key={plan.id} className="calendar-plan-card">
                  <div className="calendar-plan-main">
                    <div className="calendar-plan-title">
                      <PlanIcon size={18} strokeWidth={1.75} aria-hidden="true" />
                      <strong>{plan.title}</strong>
                    </div>
                    <div className="calendar-plan-member">{getMemberName(plan.user_id)}</div>
                    {plan.hours_worked != null && (
                      <span className="calendar-hours-pill">
                        <Clock size={14} strokeWidth={1.75} />
                        {formatWorkedHours(plan.hours_worked)}
                      </span>
                    )}
                    {plan.note && <div className="calendar-plan-note">{plan.note}</div>}
                  </div>
                  <div className="calendar-plan-actions">
                    <button type="button" onClick={() => openEditPlan(plan)} className="calendar-icon-button calendar-icon-button-edit" aria-label="Edytuj wpis">
                      <Pencil size={18} strokeWidth={1.75} />
                    </button>
                    <button type="button" onClick={() => removePlan(plan)} className="calendar-icon-button calendar-icon-button-delete" aria-label="Usuń wpis">
                      <Trash2 size={18} strokeWidth={1.75} />
                    </button>
                  </div>
                </div>
              )
            })}
            {selectedPlans.length >= 2 && (
              <button type="button" onClick={() => void removeDayPlans(selectedDate, selectedPlans)} className="calendar-delete-day-link">
                Usuń wszystkie wpisy tego dnia
              </button>
            )}
          </div>
        )}

        {selectedJobs.length > 0 && (
          <div className="calendar-plan-list">
            {selectedJobs.map((job) => {
              const range = getRange(job)
              const starts = range && toDateString(range.start) === selectedDate
              const moving = String(movingJobId) === String(job.id + ':' + selectedDate)
              return (
                <div key={'job-' + job.id} className="calendar-plan-card">
                  <div className="calendar-plan-main">
                    <button type="button" onClick={() => onOpenJob(job)} className="calendar-job-button">
                      <div className="calendar-plan-title">
                        <HardHat size={18} strokeWidth={1.75} />
                        <strong>{job.name}</strong>
                      </div>
                      <div className="calendar-plan-member">Cała ekipa</div>
                    </button>
                  </div>
                  {getJobDayHours(job.id, selectedDate) > 0 && (
                    <span className="calendar-hours-pill">
                      <Clock size={14} strokeWidth={1.75} />
                      {formatWorkedHours(getJobDayHours(job.id, selectedDate))}
                    </span>
                  )}
                  {starts && (
                    <div className="calendar-job-move-actions">
                      <button type="button" onClick={() => { const r = getRange(job); if (r) void moveJob(job, toDateString(addDays(r.start, -1))) }} disabled={moving} aria-label="Przesuń dzień wstecz">←</button>
                      <button type="button" onClick={() => { const r = getRange(job); if (r) void moveJob(job, toDateString(addDays(r.start, 1))) }} disabled={moving} aria-label="Przesuń dzień do przodu">→</button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={moving}
                    onClick={() => void removeJobDayFromCalendar(job, selectedDate)}
                    className="calendar-delete-job-link"
                  >
                    Usuń ten dzień z kalendarza
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {(showForm || editingPlan) && (
        <div className="finance-cost-sheet-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget && !saving && !savingEdit) {
            setShowForm(false)
            closeEditPlan()
          }
        }}>
          <form
            onSubmit={editingPlan ? saveEditedPlan : savePlan}
            className="finance-cost-sheet"
          >
            <div className="finance-cost-sheet-handle" />
            <div className="finance-cost-sheet-header">
              <div>
                <h2>{editingPlan ? 'Edytuj dzień' : 'Dodaj dzień'}</h2>
                <p>{editingPlan ? 'Zmień godziny pracy lub notatkę' : 'Wprowadź dzień pracy lub nieobecność'}</p>
              </div>
              <button type="button" className="finance-cost-sheet-close" onClick={() => { setShowForm(false); closeEditPlan() }} disabled={saving || savingEdit} aria-label="Zamknij">
                <X size={20} strokeWidth={1.75} />
              </button>
            </div>

            <div className="finance-cost-sheet-fields">
              {!editingPlan ? (
                <>
                  <div className="finance-cost-sheet-field">
                    <label>Rodzaj</label>
                    <div className="calendar-select-wrap">
                      <select
                        value={type}
                        onChange={(e) => {
                          const nextType = e.target.value
                          setType(nextType)
                          setJobId('')
                          setFormErrors({})
                          if (nextType !== 'job') {
                            setHoursWorked('')
                            setMinutesWorked('')
                          }
                        }}
                      >
                        <option value="job">Robota</option>
                        <option value="vacation">Urlop</option>
                        <option value="sick">Chorobowe</option>
                        <option value="day_off">Dzień wolny</option>
                        <option value="delegation">Delegacja</option>
                        <option value="other">Inne</option>
                      </select>
                      <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
                    </div>
                  </div>

                  <div className={'finance-cost-sheet-field' + (formErrors.userId ? ' has-error' : '')}>
                    <label>Kto</label>
                    <div className="calendar-select-wrap">
                      <select value={userId} onChange={(e) => { setUserId(e.target.value); setFormErrors((current) => ({ ...current, userId: '' })) }}>
                        <option value="">Cała ekipa</option>
                        {organizationMembers
                          .filter((member, index, members) => {
                            const label = String(member.display_name || member.email || 'Pracownik').trim().toLocaleLowerCase('pl-PL')
                            return members.findIndex((candidate) =>
                              String(candidate.display_name || candidate.email || 'Pracownik').trim().toLocaleLowerCase('pl-PL') === label
                            ) === index
                          })
                          .map((member) => (
                            <option key={member.user_id} value={member.user_id}>{member.display_name || member.email || 'Pracownik'}</option>
                          ))}
                      </select>
                      <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
                    </div>
                    {formErrors.userId && <small>{formErrors.userId}</small>}
                  </div>

                  {type === 'job' && (
                    <div className={'finance-cost-sheet-field' + (formErrors.jobId ? ' has-error' : '')}>
                      <label>Robota</label>
                      <div className="calendar-select-wrap">
                        <select value={jobId} onChange={(e) => { setJobId(e.target.value); setFormErrors((current) => ({ ...current, jobId: '' })) }}>
                          <option value="">Wybierz robotę</option>
                          {jobs.filter((job) => Number(job.progress ?? 0) < 100).map((job) => (
                            <option key={job.id} value={job.id}>{job.name} · {job.location || 'brak lokalizacji'}</option>
                          ))}
                        </select>
                        <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
                      </div>
                      {formErrors.jobId && <small>{formErrors.jobId}</small>}
                    </div>
                  )}

                  {type !== 'job' && (
                    <div className="finance-cost-sheet-field">
                      <label>Opis</label>
                      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Np. Urlop wypoczynkowy" />
                    </div>
                  )}

                  <div className="finance-cost-sheet-field">
                    <label>Od</label>
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        const nextDate = e.target.value
                        setStartDate(nextDate)
                        if (!multiDay) setEndDate(nextDate)
                        setFormErrors((current) => ({ ...current, startDate: '', endDate: '' }))
                      }}
                    />
                    {formErrors.startDate && <small>{formErrors.startDate}</small>}
                  </div>

                  <div className="calendar-multi-day-row">
                    <span>Kilka dni</span>
                    <button
                      type="button"
                      className={'calendar-switch' + (multiDay ? ' is-on' : '')}
                      onClick={() => {
                        const next = !multiDay
                        setMultiDay(next)
                        if (!next) setEndDate(startDate)
                        setFormErrors((current) => ({ ...current, endDate: '' }))
                      }}
                      aria-pressed={multiDay}
                    >
                      <span />
                    </button>
                  </div>

                  {multiDay && (
                    <div className={'finance-cost-sheet-field' + (formErrors.endDate ? ' has-error' : '')}>
                      <label>Do</label>
                      <input
                        type="date"
                        value={endDate}
                        min={startDate}
                        onChange={(e) => {
                          setEndDate(e.target.value)
                          setFormErrors((current) => ({ ...current, endDate: '' }))
                        }}
                      />
                      {formErrors.endDate && <small>{formErrors.endDate}</small>}
                    </div>
                  )}

                  {type === 'job' && (
                    <div className={'finance-cost-sheet-field' + (formErrors.time ? ' has-error' : '')}>
                      <label>Czas pracy</label>
                      <div className="calendar-time-quick">
                        {[4, 6, 8, 10].map((value) => {
                          const active = Number(hoursWorked) === value && Number(minutesWorked || 0) === 0
                          return (
                            <button
                              key={value}
                              type="button"
                              className={active ? 'is-active' : ''}
                              onClick={() => setQuickHours(value)}
                            >
                              {value} h
                            </button>
                          )
                        })}
                      </div>
                      <div className="calendar-time-custom">
                        <input
                          type="number"
                          min="0"
                          max="24"
                          step="1"
                          inputMode="numeric"
                          value={hoursWorked}
                          onChange={(e) => { setHoursWorked(e.target.value); setFormErrors((current) => ({ ...current, time: '' })) }}
                          placeholder="Godziny"
                        />
                        <input
                          type="number"
                          min="0"
                          max="59"
                          step="1"
                          inputMode="numeric"
                          value={minutesWorked}
                          onChange={(e) => { setMinutesWorked(e.target.value); setFormErrors((current) => ({ ...current, time: '' })) }}
                          placeholder="Minuty"
                        />
                      </div>
                      {formErrors.time && <small>{formErrors.time}</small>}
                    </div>
                  )}

                  <div className="finance-cost-sheet-field">
                    <label>Opis</label>
                    <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Notatka" />
                  </div>
                </>
              ) : (
                <>
                  {editingPlan.plan_type === 'job' ? (
                    <>
                      <div className="finance-cost-sheet-field">
                        <label>Robota</label>
                        <div className="calendar-select-wrap">
                          <select autoComplete="off" value={editJobId} onChange={(e) => setEditJobId(e.target.value)}>
                            <option value="">Wybierz robotę</option>
                            {jobs
                              .filter((job) => normalizeJobStage(job) === 'W toku')
                              .map((job) => (
                                <option key={job.id} value={job.id}>{job.name} · {job.location || 'brak lokalizacji'}</option>
                              ))}
                          </select>
                          <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
                        </div>
                      </div>
                      <div className="finance-cost-sheet-field">
                        <label>Kto</label>
                        <div className="calendar-select-wrap">
                          <select autoComplete="off" value={editUserId} onChange={(e) => setEditUserId(e.target.value)}>
                            <option value="">Cała ekipa</option>
                            {organizationMembers
                              .filter((member, index, members) => {
                                const label = String(member.display_name || member.email || 'Pracownik').trim().toLocaleLowerCase('pl-PL')
                                return members.findIndex((candidate) =>
                                  String(candidate.display_name || candidate.email || 'Pracownik').trim().toLocaleLowerCase('pl-PL') === label
                                ) === index
                              })
                              .map((member) => (
                                <option key={member.user_id} value={member.user_id}>{member.display_name || member.email || 'Pracownik'}</option>
                              ))}
                          </select>
                          <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="finance-cost-sheet-field">
                      <label>Wpis</label>
                      <input value={editingPlan.title || ''} readOnly />
                    </div>
                  )}
                  <div className="finance-cost-sheet-field">
                    <label>Data</label>
                    <input type="date" value={String(editingPlan.plan_date || '')} readOnly />
                  </div>
                  {editingPlan.plan_type === 'job' && (
                    <div className="finance-cost-sheet-field">
                      <label>Czas pracy</label>
                      <div className="calendar-time-quick">
                        {[4, 6, 8, 10].map((value) => {
                          const active = Number(editHours) === value && Number(editMinutes || 0) === 0
                          return (
                            <button
                              key={value}
                              type="button"
                              className={active ? 'is-active' : ''}
                              onClick={() => { setEditHours(String(value)); setEditMinutes('0') }}
                            >
                              {value} h
                            </button>
                          )
                        })}
                      </div>
                      <div className="calendar-time-custom">
                        <input type="number" min="0" max="24" step="1" inputMode="numeric" value={editHours} onChange={(e) => setEditHours(e.target.value)} placeholder="Godziny" />
                        <input type="number" min="0" max="59" step="1" inputMode="numeric" value={editMinutes} onChange={(e) => setEditMinutes(e.target.value)} placeholder="Minuty" />
                      </div>
                    </div>
                  )}
                  <div className="finance-cost-sheet-field">
                    <label>Opis</label>
                    <textarea value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Notatka" />
                  </div>
                </>
              )}
            </div>

            {(saveMessage && !editingPlan) && (
              <div className="finance-cost-sheet-error">{saveMessage}</div>
            )}

            <div className="finance-cost-sheet-actions">
              <button type="button" className="finance-cost-sheet-cancel" onClick={() => { setShowForm(false); closeEditPlan() }} disabled={saving || savingEdit}>
                Anuluj
              </button>
              <button type="submit" className="finance-cost-sheet-save" disabled={saving || savingEdit}>
                {saving || savingEdit ? 'Zapisuję…' : editingPlan ? 'Zapisz zmiany' : 'Zapisz dzień'}
              </button>
            </div>
          </form>
        </div>
      )}

      {saveMessage && !showForm && !editingPlan && (
        <div className="calendar-save-message">{saveMessage}</div>
      )}
      {saveToast && (
        <div className="calendar-save-toast" role="status">Zapisano</div>
      )}
    </div>
  )
}
/* =====================================================
   DOLNE MENU
   ===================================================== */

function BottomNavigation({ activePage, onChange }) {
  const [moreOpen, setMoreOpen] = useState(false)
  const secondary = [
    ['offers', 'Oferty'],
    ['clients', 'Klienci'],
    ['invoices', 'Faktury'],
    ['settings', 'Ustawienia'],
  ]
  const secondaryActive = secondary.some(([page]) => page === activePage)

  return (
    <>
      {moreOpen && (
        <div className="bottom-more-menu" role="menu">
          <div style={{ padding: '8px 14px 4px', color: '#94a3b8', fontSize: '10px', fontWeight: 700, letterSpacing: '0.08em' }}>
            WERSJA 2026.10.05-cost-sheet
          </div>
          {secondary.map(([page, label]) => (
            <button
              key={page}
              type="button"
              className={activePage === page ? 'bottom-more-item active' : 'bottom-more-item'}
              onClick={() => {
                onChange(page)
                setMoreOpen(false)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <nav className="bottom-navigation" aria-label="Główna nawigacja">
        <NavButton icon={Home} label="Start" active={activePage === 'start'} onClick={() => { onChange('start'); setMoreOpen(false) }} />
        <NavButton icon={CalendarDays} label="Terminarz" active={activePage === 'calendar'} onClick={() => { onChange('calendar'); setMoreOpen(false) }} />
        <NavButton icon={Wrench} label="Realizacje" active={activePage === 'jobs'} onClick={() => { onChange('jobs'); setMoreOpen(false) }} />
        <NavButton icon={Receipt} label="Finanse" active={activePage === 'finance'} onClick={() => { onChange('finance'); setMoreOpen(false) }} />
        <NavButton icon={MoreHorizontal} label="Więcej" active={secondaryActive || moreOpen} onClick={() => setMoreOpen((value) => !value)} />
      </nav>
    </>
  )
}


/* =====================================================
   PRZYCISK MENU
   ===================================================== */

function NavButton({ icon: Icon, label, active, onClick }) {
  return (
    <button
      type="button"
      className={active ? 'nav-item active' : 'nav-item'}
      onClick={onClick}
      aria-current={active ? 'page' : undefined}
    >
      <Icon size={22} strokeWidth={1.75} aria-hidden="true" />
      <small>{label}</small>
    </button>
  )
}


/* =====================================================
   OBLICZENIA
   ===================================================== */

function calculateTotal(
  job
) {

  return (

    (Number(
      job.quantities?.mb
    ) || 0) *

      (Number(
        job.rates?.mb
      ) || 0)

    +

    (Number(
      job.quantities?.m2
    ) || 0) *

      (Number(
        job.rates?.m2
      ) || 0)

    +

    (Number(
      job.quantities?.kg
    ) || 0) *

      (Number(
        job.rates?.kg
      ) || 0)

  )

}


/* =====================================================
   DZISIEJSZA DATA
   ===================================================== */

function getCurrentTimeString() {

  const now =
    new Date()


  const hours =
    String(
      now.getHours()
    ).padStart(
      2,
      '0'
    )


  const minutes =
    String(
      now.getMinutes()
    ).padStart(
      2,
      '0'
    )


  return (
    `${hours}:${minutes}`
  )

}


function getTodayString() {

  const now =
    new Date()


  const year =
    now.getFullYear()


  const month =
    String(
      now.getMonth() + 1
    ).padStart(
      2,
      '0'
    )


  const day =
    String(
      now.getDate()
    ).padStart(
      2,
      '0'
    )


  return (
    `${year}-${month}-${day}`
  )

}


/* =====================================================
   PIENIĄDZE
   ===================================================== */

function formatMoney(
  value
) {
  return formatDisplayMoney(value)
}


/* =====================================================
   DATA
   ===================================================== */

function formatCreatedAt(
  value
) {

  if (!value) {
    return ''
  }

  const date =
    new Date(value)

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return ''
  }

  return (
    `${String(date.getDate()).padStart(2, '0')}.` +
    `${String(date.getMonth() + 1).padStart(2, '0')}.` +
    `${date.getFullYear()} • ` +
    `${String(date.getHours()).padStart(2, '0')}:` +
    `${String(date.getMinutes()).padStart(2, '0')}`
  )

}


function formatDeadlineShort(date) {
  if (!date) return ''
  const parts = String(date).split('-')
  if (parts.length !== 3) return String(date)
  const months = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru']
  const monthIndex = Number(parts[1]) - 1
  const day = Number(parts[2])
  if (!Number.isFinite(day) || monthIndex < 0 || monthIndex > 11) return String(date)
  return `do ${day} ${months[monthIndex]}`
}

function formatDate(
  date
) {

  if (
    !date
  ) {
    return ''
  }


  const parts =
    date.split('-')


  if (
    parts.length !== 3
  ) {
    return date
  }


  return (

    `${parts[2]}.` +

    `${parts[1]}.` +

    `${parts[0]}`

  )

}


export default App


