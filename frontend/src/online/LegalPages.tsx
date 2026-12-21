import type { ReactNode } from 'react'
import { BrainCircuit } from 'lucide-react'
import { CONTACT, TERMS_VERSION } from './config'

const mail = <a className="underline" href={`mailto:${CONTACT}`}>{CONTACT}</a>

function Legal({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main id="main" className="mx-auto max-w-2xl px-4 py-10 [&_h2]:mt-8 [&_h2]:font-display [&_h2]:text-xl [&_li]:mt-1 [&_p]:mt-3 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5">
      <a href="/" className="flex items-center gap-2 font-display text-xl"><BrainCircuit className="size-6 text-accent" aria-hidden />NeuroCV</a>
      <h1 className="mt-8 font-display text-3xl">{title}</h1>
      <p className="text-sm text-muted">Version of {TERMS_VERSION}</p>
      {children}
    </main>
  )
}

export function PrivacyPage() {
  return (
    <Legal title="Privacy policy">
      <p>NeuroCV is interview practice, made by one person. This page says what it saves about you, where, and how to get rid of it. Questions: {mail}.</p>
      <h2>What is saved, and why</h2>
      <ul>
        <li><strong>From Google when you sign in:</strong> your name, email address, the link to your profile picture and an account number. Only to know which interviews are yours.</li>
        <li><strong>What you type or dictate:</strong> your answers as text, with their scores, reviews and coach messages. To show your reviews and progress.</li>
        <li><strong>Facts you confirm:</strong> skills, projects and job requirements, if you choose to add them. To ask questions about them.</li>
        <li><strong>Camera summaries, only if you switch them on in Settings:</strong> a few percentages per question, such as how often your face was in the picture. They never change your score.</li>
        <li><strong>Your agreement:</strong> which version of this page you accepted, and when.</li>
      </ul>
      <h2>What never reaches NeuroCV</h2>
      <ul>
        <li>Your voice, camera pictures or video. Speech is turned into text inside your browser.</li>
        <li>Your resume file. It is read inside your browser, and only the facts you confirm are saved.</li>
      </ul>
      <p>If you turn on “my browser’s online speech recognition” in Settings, your browser’s maker (such as Google, Microsoft or Apple) receives the sound while you dictate. It is off unless you choose it.</p>
      <h2>Who handles it</h2>
      <ul>
        <li><strong>Google Firebase</strong> handles sign-in and stores your data. The database is in Mumbai, India. Google may process sign-in details in other countries.</li>
        <li><strong>Cloudflare</strong> delivers the website. Like any web host, it sees your internet address when you visit.</li>
      </ul>
      <p>Nobody else gets your data. It is not sold, used for advertising or used to train AI models. There is no tracking or analytics. The person who runs NeuroCV can technically open the database, and does so only to fix a problem or answer your request.</p>
      <h2>Your choices</h2>
      <ul>
        <li><strong>See and take it:</strong> Settings → Your account → Download my data.</li>
        <li><strong>Correct it:</strong> edit your confirmed facts in Practice, or write to {mail}.</li>
        <li><strong>Delete it, or take back your agreement:</strong> Settings → Your account → Delete my account. It is deleted at once.</li>
        <li><strong>Complain:</strong> write to {mail} first. If that doesn’t help, you can go to the Data Protection Board of India.</li>
      </ul>
      <h2>How long it is kept</h2>
      <p>Until you delete it. Safety copies, if any are made, are replaced within 35 days. If a leak ever affects you, you will be told by email without delay.</p>
      <h2>Cookies and age</h2>
      <p>There are no advertising or tracking cookies. Your browser stores your sign-in, preferences and unsent drafts on your device. NeuroCV is for people aged 18 or older.</p>
    </Legal>
  )
}

export function TermsPage() {
  return (
    <Legal title="Terms of use">
      <h2>What NeuroCV is</h2>
      <p>A free tool to practise interviews. The interviewers are computer characters with computer-made voices, not real people. Scores come from fixed rules that look for structure and expected ideas. They are practice estimates and can be wrong. They don’t predict whether anyone will hire you, and must not be used to choose or reject people.</p>
      <h2>Using it</h2>
      <ul>
        <li>You are 18 or older and use your own Google account.</li>
        <li>Only add your own details. Don’t enter other people’s private information or secrets of your employer.</li>
        <li>Don’t try to reach other people’s data, overload the service or copy its question collection.</li>
      </ul>
      <h2>What you write is yours</h2>
      <p>NeuroCV uses your answers only to run your practice, as the privacy policy explains.</p>
      <h2>No promises</h2>
      <p>NeuroCV is offered as it is. It runs on free services, so it can be slow, reach a daily limit, change or stop. Download anything you want to keep. As far as the law allows, there is no liability for loss that results from using it. Nothing here limits rights the law gives you.</p>
      <h2>Changes and contact</h2>
      <p>If these terms change in a way that matters, you will be asked to agree again. Accounts that break them can be closed. The law of India applies. Contact: {mail}.</p>
    </Legal>
  )
}
