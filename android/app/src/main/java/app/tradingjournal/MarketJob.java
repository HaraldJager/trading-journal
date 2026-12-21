package app.tradingjournal;

import android.app.job.JobParameters;
import android.app.job.JobService;

/** Actualisation automatique du widget Marché (toutes les 15 min minimum, imposé par Android). */
public class MarketJob extends JobService {
    @Override
    public boolean onStartJob(JobParameters params) {
        new Thread(() -> {
            try { MarketData.fetch(getApplicationContext()); } catch (Exception e) { MarketData.setError(getApplicationContext()); }
            MarketWidget.renderAll(getApplicationContext());
            jobFinished(params, false);
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) { return true; }
}
