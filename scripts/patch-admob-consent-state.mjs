/**
 * Adds `getConsentState` to the AdMob plugin on iOS and Android (#558).
 *
 * Google's rule after a failed consent update is to check `canRequestAds`, but
 * @capacitor-community/admob 8.3.0 reports it (and whether a way back to the
 * privacy choices is required) only when the update succeeds. The new method
 * reads both at any time, plus, on iOS, the stored answers that decide whether
 * to show Apple's tracking prompt.
 *
 * Without it the app asks for no ads at all, so unlike the banner patches this
 * one throws when it can't be applied: `npm ci` and every app build then stop.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const IOS = 'ios/Sources/AdMobPlugin'
const ANDROID = 'android/src/main/java/com/getcapacitor/community/admob'

/** Each edit puts `add` straight before the one place `before` appears. */
const EDITS = [
  {
    file: `${IOS}/AdMobPlugin.swift`,
    marker: 'CAPPluginMethod(name: "getConsentState"',
    before: '        CAPPluginMethod(name: "showPrivacyOptionsForm", returnType: CAPPluginReturnPromise),\n',
    add: '        CAPPluginMethod(name: "getConsentState", returnType: CAPPluginReturnPromise),\n',
  },
  {
    file: `${IOS}/AdMobPlugin.swift`,
    marker: '@objc func getConsentState(',
    before: '    @objc func showPrivacyOptionsForm(_ call: CAPPluginCall) {\n',
    add: `    @objc func getConsentState(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.consentExecutor.getConsentState(call)
        }
    }

`,
  },
  {
    file: `${IOS}/Consent/ConsentExecutor.swift`,
    marker: 'func getConsentState(',
    before: '    func resetConsentInfo(_ call: CAPPluginCall) {\n',
    add: `    /// Decanti: what the SDK knows now, also after a failed update.
    func getConsentState(_ call: CAPPluginCall) {
        call.resolve([
            "status": self.getConsentStatusString(ConsentInformation.shared.consentStatus),
            "isConsentFormAvailable": ConsentInformation.shared.formStatus == FormStatus.available,
            "canRequestAds": ConsentInformation.shared.canRequestAds,
            "privacyOptionsRequirementStatus": self.getPrivacyOptionsRequirementStatus(ConsentInformation.shared.privacyOptionsRequirementStatus),
            "gdprApplies": UserDefaults.standard.integer(forKey: "IABTCF_gdprApplies"),
            "purposeConsents": UserDefaults.standard.string(forKey: "IABTCF_PurposeConsents") ?? ""
        ])
    }

`,
  },
  {
    file: `${ANDROID}/AdMob.java`,
    marker: 'public void getConsentState(',
    before: '    @PluginMethod\n    public void showPrivacyOptionsForm(final PluginCall call) {\n',
    add: `    @PluginMethod
    public void getConsentState(final PluginCall call) {
        adConsentExecutor.getConsentState(call);
    }

`,
  },
  {
    file: `${ANDROID}/consent/AdConsentExecutor.java`,
    marker: 'public void getConsentState(',
    before: '    @PluginMethod\n    public void resetConsentInfo(final PluginCall call, BiConsumer<String, JSObject> notifyListenersFunction) {\n',
    add: `    /** Decanti: what the SDK knows now, also after a failed update. */
    public void getConsentState(final PluginCall call) {
        try {
            ensureConsentInfo();
            JSObject state = new JSObject();
            state.put("status", getConsentStatusString(consentInformation.getConsentStatus()));
            state.put("isConsentFormAvailable", consentInformation.isConsentFormAvailable());
            state.put("canRequestAds", consentInformation.canRequestAds());
            state.put("privacyOptionsRequirementStatus", consentInformation.getPrivacyOptionsRequirementStatus().name());
            call.resolve(state);
        } catch (Exception ex) {
            call.reject(ex.getLocalizedMessage(), ex);
        }
    }

`,
  },
]

/** `root` is the plugin's folder. Safe to run again. */
export function patchConsentState(root) {
  let changed = false
  for (const { file, marker, before, add } of EDITS) {
    const path = resolve(root, file)
    const source = readFileSync(path, 'utf8')
    if (source.includes(marker)) continue
    if (source.split(before).length !== 2) {
      throw new Error(`[patch-admob-consent] ${file} changed, so getConsentState can't be added. Update scripts/patch-admob-consent-state.mjs: without it the app asks for no ads (#558).`)
    }
    writeFileSync(path, source.replace(before, () => add + before))
    changed = true
  }
  if (changed) console.log('[patch-admob-consent] Added getConsentState on iOS and Android')
}
