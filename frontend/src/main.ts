import { createPinia } from 'pinia'
import { createApp } from 'vue'

import { initializeApplication } from '@/app/bootstrap'
import App from './App.vue'
import router from './router'
import './styles/tokens.css'
import './styles/index.css'
import './styles/base.scss'
import './styles/transitions.scss'

const app = createApp(App)
const pinia = createPinia()

app.use(pinia)
await initializeApplication(pinia, router)
app.use(router)
app.mount('#app')
