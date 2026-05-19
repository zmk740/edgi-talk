#include <rtthread.h>
#include <stdlib.h>
#include "deepcraft/deepcraft_readymodel_cough.h"
#include "cough_model.h"

static rt_mutex_t g_cough_lock = RT_NULL;
static int g_cough_count_10s = 0;

static void cough_model_lock(void)
{
    if (g_cough_lock != RT_NULL)
    {
        rt_mutex_take(g_cough_lock, RT_WAITING_FOREVER);
    }
}

static void cough_model_unlock(void)
{
    if (g_cough_lock != RT_NULL)
    {
        rt_mutex_release(g_cough_lock);
    }
}

void cough_model_start(void)
{
    PP_config_t config;

    if (g_cough_lock == RT_NULL)
    {
        g_cough_lock = rt_mutex_create("cough", RT_IPC_FLAG_FIFO);
        if (g_cough_lock == RT_NULL)
        {
            rt_kprintf("cough: mutex create failed\n");
        }
    }

    IMAI_AED_init();

    config.confidence = 0.80f;
    config.average = 1;
    config.subsequent = 1;
    config.pool = 1;
    config.pool_selection = 1;
    IMAI_AED_sensitivity(config);

    rt_kprintf("cough: DEEPCRAFT model initialized\n");
}

int cough_model_feed_sample(float sample)
{
    int output[IMAI_DATA_OUT_COUNT] = {0};
    int enqueue_ret;
    int dequeue_ret;
    int detected = 0;

    cough_model_lock();

    enqueue_ret = IMAI_AED_enqueue(&sample);
    if (enqueue_ret != IMAI_RET_SUCCESS)
    {
        cough_model_unlock();
        return enqueue_ret;
    }

    dequeue_ret = IMAI_AED_dequeue(output);
    if (dequeue_ret == IMAI_RET_SUCCESS)
    {
        detected = output[1] != 0;
        if (detected)
        {
            g_cough_count_10s++;
        }
    }

    cough_model_unlock();
    return detected;
}

int cough_model_get_and_reset_count_10s(void)
{
    int count;

    cough_model_lock();
    count = g_cough_count_10s;
    g_cough_count_10s = 0;
    cough_model_unlock();

    return count;
}

static int cough_model_test(int argc, char **argv)
{
    float sample = 0.0f;
    int detected;

    if (argc > 1)
    {
        sample = (float)atof(argv[1]);
    }

    detected = cough_model_feed_sample(sample);
    rt_kprintf("cough: sample=%d.%03d detected=%d count_10s=%d\n",
               (int)sample,
               (int)((sample - (int)sample) * 1000.0f),
               detected,
               g_cough_count_10s);

    return 0;
}
MSH_CMD_EXPORT(cough_model_test, feed one float sample to DEEPCRAFT cough model);
