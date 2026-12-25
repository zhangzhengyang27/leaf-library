import '../assets/main.css'
import { createApp } from 'vue'
import LauncherApp from './LauncherApp.vue'
import { useTheme } from '../composables/useTheme'

const app = createApp(LauncherApp)
app.mount('#app')
void useTheme().initTheme()
