/** The interview engine that runs in the browser, saving to this browser's own storage. */
import { activeProfile, setActiveProfile, type Api } from '../lib/api'
import { createLocalApi } from './local'
import { chance } from './selection'
import { browserStore } from './store'

export const browserApi: Api = createLocalApi({
  now: Date.now,
  id: (prefix) => `${prefix}_${crypto.randomUUID().replaceAll('-', '').slice(0, 20)}`,
  rng: () => chance,
  store: browserStore,
  profile: activeProfile,
  setProfile: setActiveProfile,
})
