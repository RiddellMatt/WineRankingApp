package com.northline.decanti;

import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerClient.InstallReferrerResponse;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The link that led to this install, from the Play Store (#538).
 * src/lib/installSource.ts asks once and reads the campaign out of it.
 */
@CapacitorPlugin(name = "DecantiInstallSource")
public class DecantiInstallSourcePlugin extends Plugin {

    @PluginMethod
    public void installReferrer(PluginCall call) {
        InstallReferrerClient client = InstallReferrerClient.newBuilder(getContext()).build();
        // Play can disconnect after it has answered; the call takes one reply.
        AtomicBoolean answered = new AtomicBoolean(false);
        try {
            client.startConnection(
                new InstallReferrerStateListener() {
                    @Override
                    public void onInstallReferrerSetupFinished(int responseCode) {
                        if (!answered.compareAndSet(false, true)) return;
                        try {
                            if (responseCode == InstallReferrerResponse.OK) {
                                resolve(call, client.getInstallReferrer().getInstallReferrer());
                            } else if (responseCode == InstallReferrerResponse.FEATURE_NOT_SUPPORTED) {
                                // An old Play Store will never have an answer.
                                resolve(call, "");
                            } else {
                                call.reject("The Play Store gave no install referrer.", "UNAVAILABLE");
                            }
                        } catch (Exception e) {
                            call.reject("The Play Store gave no install referrer.", "UNAVAILABLE", e);
                        } finally {
                            client.endConnection();
                        }
                    }

                    @Override
                    public void onInstallReferrerServiceDisconnected() {
                        if (!answered.compareAndSet(false, true)) return;
                        call.reject("The Play Store disconnected.", "UNAVAILABLE");
                    }
                }
            );
        } catch (Exception e) {
            // Some phones refuse the connection outright.
            if (answered.compareAndSet(false, true)) {
                call.reject("The Play Store refused the connection.", "UNAVAILABLE", e);
            }
        }
    }

    private static void resolve(PluginCall call, String referrer) {
        JSObject result = new JSObject();
        result.put("referrer", referrer == null ? "" : referrer);
        call.resolve(result);
    }
}
