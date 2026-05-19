#include <rtthread.h>
#include <rtdevice.h>
#include <board.h>
#include <sys/socket.h>
#include <netdb.h>
#include <unistd.h>
#include <stdint.h>
#include <string.h>
#include "aht10.h"
#include "cough_model.h"

#define LED_PIN_G               GET_PIN(16, 6)

#define MQTT_HOST               "101.133.139.63"
#define MQTT_PORT               "1883"
#define MQTT_CLIENT_ID          "edgitalk_board_001"
#define MQTT_USERNAME           "edgitalk"
#define MQTT_PASSWORD           "edgitalk"
#define MQTT_TOPIC              "edgitalk/001/telemetry"
#define AHT20_I2C_BUS_NAME      "i2c1"
#define AUTO_PUBLISH_DELAY_MS   8000
#define AUTO_PUBLISH_PERIOD_MS  10000

static aht10_device_t g_aht10_dev = RT_NULL;
static rt_mutex_t g_publish_lock = RT_NULL;

static int mqtt_encode_remaining_length(uint8_t *buf, int length)
{
    int i = 0;

    do
    {
        uint8_t encoded = length % 128;
        length /= 128;
        if (length > 0)
        {
            encoded |= 128;
        }
        buf[i++] = encoded;
    }
    while (length > 0 && i < 4);

    return i;
}

static int mqtt_write_utf8(uint8_t *buf, const char *str)
{
    uint16_t len = (uint16_t)strlen(str);

    buf[0] = (uint8_t)(len >> 8);
    buf[1] = (uint8_t)(len & 0xff);
    memcpy(buf + 2, str, len);

    return len + 2;
}

static int mqtt_send_all(int sock, const uint8_t *buf, int len)
{
    int sent = 0;

    while (sent < len)
    {
        int ret = send(sock, buf + sent, len - sent, 0);
        if (ret <= 0)
        {
            return -1;
        }
        sent += ret;
    }

    return 0;
}

static int mqtt_open_socket(void)
{
    struct addrinfo hints;
    struct addrinfo *res = RT_NULL;
    int sock = -1;

    memset(&hints, 0, sizeof(hints));
    hints.ai_family = AF_INET;
    hints.ai_socktype = SOCK_STREAM;

    if (getaddrinfo(MQTT_HOST, MQTT_PORT, &hints, &res) != 0 || res == RT_NULL)
    {
        rt_kprintf("mqtt: getaddrinfo failed\n");
        return -1;
    }

    sock = socket(res->ai_family, res->ai_socktype, res->ai_protocol);
    if (sock < 0)
    {
        rt_kprintf("mqtt: socket failed\n");
        freeaddrinfo(res);
        return -1;
    }

    if (connect(sock, res->ai_addr, res->ai_addrlen) != 0)
    {
        rt_kprintf("mqtt: connect failed\n");
        closesocket(sock);
        sock = -1;
    }

    freeaddrinfo(res);
    return sock;
}

static int mqtt_connect_packet(int sock)
{
    uint8_t packet[256];
    uint8_t variable_payload[220];
    int pos = 0;
    int payload_len = 0;
    uint8_t flags = 0x02;
    uint8_t ack[4];
    int ret;

    payload_len += mqtt_write_utf8(variable_payload + payload_len, "MQTT");
    variable_payload[payload_len++] = 4;
    flags |= 0x80;
    flags |= 0x40;
    variable_payload[payload_len++] = flags;
    variable_payload[payload_len++] = 0;
    variable_payload[payload_len++] = 60;
    payload_len += mqtt_write_utf8(variable_payload + payload_len, MQTT_CLIENT_ID);
    payload_len += mqtt_write_utf8(variable_payload + payload_len, MQTT_USERNAME);
    payload_len += mqtt_write_utf8(variable_payload + payload_len, MQTT_PASSWORD);

    packet[pos++] = 0x10;
    pos += mqtt_encode_remaining_length(packet + pos, payload_len);
    memcpy(packet + pos, variable_payload, payload_len);
    pos += payload_len;

    if (mqtt_send_all(sock, packet, pos) != 0)
    {
        return -1;
    }

    ret = recv(sock, ack, sizeof(ack), 0);
    if (ret < 4 || ack[0] != 0x20 || ack[1] != 0x02 || ack[3] != 0x00)
    {
        rt_kprintf("mqtt: connack failed ret=%d code=%d\n", ret, ret >= 4 ? ack[3] : -1);
        return -1;
    }

    return 0;
}

static int mqtt_publish_packet(int sock, const char *topic, const char *payload)
{
    uint8_t packet[512];
    int pos = 0;
    int topic_len = strlen(topic);
    int payload_len = strlen(payload);
    int remain_len = 2 + topic_len + payload_len;

    packet[pos++] = 0x30;
    pos += mqtt_encode_remaining_length(packet + pos, remain_len);
    packet[pos++] = (uint8_t)(topic_len >> 8);
    packet[pos++] = (uint8_t)(topic_len & 0xff);
    memcpy(packet + pos, topic, topic_len);
    pos += topic_len;
    memcpy(packet + pos, payload, payload_len);
    pos += payload_len;

    return mqtt_send_all(sock, packet, pos);
}

static int mqtt_disconnect_packet(int sock)
{
    const uint8_t packet[2] = {0xe0, 0x00};

    return mqtt_send_all(sock, packet, 2);
}

static int env_health_level(int temperature_x10, int humidity_x10)
{
    if (temperature_x10 < 180 || temperature_x10 > 300 ||
        humidity_x10 < 300 || humidity_x10 > 700)
    {
        return 2;
    }

    if (temperature_x10 < 200 || temperature_x10 > 280 ||
        humidity_x10 < 400 || humidity_x10 > 650)
    {
        return 1;
    }

    return 0;
}

static int float_to_x10(float value)
{
    if (value >= 0)
    {
        return (int)(value * 10.0f + 0.5f);
    }

    return (int)(value * 10.0f - 0.5f);
}

static int int_abs(int value)
{
    return value < 0 ? -value : value;
}

static int read_aht20(float *temperature, float *humidity)
{
    if (g_aht10_dev == RT_NULL)
    {
        rt_kprintf("aht20: init on %s\n", AHT20_I2C_BUS_NAME);
        g_aht10_dev = aht10_init(AHT20_I2C_BUS_NAME);
        if (g_aht10_dev == RT_NULL)
        {
            rt_kprintf("aht20: init failed\n");
            return -1;
        }
    }

    *humidity = aht10_read_humidity(g_aht10_dev);
    *temperature = aht10_read_temperature(g_aht10_dev);

    return 0;
}

static int build_sensor_payload(char *payload, int payload_size)
{
    float temperature;
    float humidity;
    int temperature_x10;
    int humidity_x10;
    int health_level;
    int cough_count_10s;

    if (read_aht20(&temperature, &humidity) != 0)
    {
        return -1;
    }

    temperature_x10 = float_to_x10(temperature);
    humidity_x10 = float_to_x10(humidity);
    health_level = env_health_level(temperature_x10, humidity_x10);
    cough_count_10s = cough_model_get_and_reset_count_10s();

    rt_snprintf(payload, payload_size,
                "{\"device_id\":\"edgitalk_001\",\"temperature\":%d.%d,\"humidity\":%d.%d,\"noise_level\":0.00,\"cough_count_10s\":%d,\"health_level\":%d}",
                temperature_x10 / 10, int_abs(temperature_x10 % 10),
                humidity_x10 / 10, int_abs(humidity_x10 % 10),
                cough_count_10s,
                health_level);

    rt_kprintf("aht20: temperature=%d.%d humidity=%d.%d cough=%d health=%d\n",
               temperature_x10 / 10, int_abs(temperature_x10 % 10),
               humidity_x10 / 10, int_abs(humidity_x10 % 10),
               cough_count_10s,
               health_level);

    return 0;
}

static int publish_mqtt_payload(const char *payload)
{
    int sock;

    if (g_publish_lock != RT_NULL)
    {
        rt_mutex_take(g_publish_lock, RT_WAITING_FOREVER);
    }

    rt_kprintf("mqtt: connecting %s:%s\n", MQTT_HOST, MQTT_PORT);
    sock = mqtt_open_socket();
    if (sock < 0)
    {
        if (g_publish_lock != RT_NULL)
        {
            rt_mutex_release(g_publish_lock);
        }
        return -1;
    }

    if (mqtt_connect_packet(sock) != 0)
    {
        closesocket(sock);
        if (g_publish_lock != RT_NULL)
        {
            rt_mutex_release(g_publish_lock);
        }
        return -1;
    }

    rt_kprintf("mqtt: connected, publishing\n");
    if (mqtt_publish_packet(sock, MQTT_TOPIC, payload) != 0)
    {
        rt_kprintf("mqtt: publish failed\n");
        closesocket(sock);
        if (g_publish_lock != RT_NULL)
        {
            rt_mutex_release(g_publish_lock);
        }
        return -1;
    }

    mqtt_disconnect_packet(sock);
    closesocket(sock);
    rt_kprintf("mqtt: published to %s\n", MQTT_TOPIC);
    if (g_publish_lock != RT_NULL)
    {
        rt_mutex_release(g_publish_lock);
    }
    return 0;
}

static int publish_sensor_telemetry(void)
{
    char sensor_payload[180];

    if (build_sensor_payload(sensor_payload, sizeof(sensor_payload)) != 0)
    {
        rt_kprintf("edgitalk: sensor read failed\n");
        return -1;
    }

    return publish_mqtt_payload(sensor_payload);
}

static int edgitalk_pub(int argc, char **argv)
{
    if (argc > 1)
    {
        return publish_mqtt_payload(argv[1]);
    }

    return publish_sensor_telemetry();
}
MSH_CMD_EXPORT(edgitalk_pub, publish AHT20 telemetry to MQTT);

static void auto_publish_entry(void *parameter)
{
    rt_thread_mdelay(AUTO_PUBLISH_DELAY_MS);

    while (1)
    {
        if (publish_sensor_telemetry() != 0)
        {
            rt_kprintf("edgitalk_auto: publish failed, will retry\n");
        }

        rt_thread_mdelay(AUTO_PUBLISH_PERIOD_MS);
    }
}

static void auto_publish_start(void)
{
    rt_thread_t tid;

    g_publish_lock = rt_mutex_create("edgi_pub", RT_IPC_FLAG_FIFO);
    if (g_publish_lock == RT_NULL)
    {
        rt_kprintf("edgitalk_auto: publish mutex create failed\n");
    }

    tid = rt_thread_create("edgi_pub", auto_publish_entry, RT_NULL, 6144, 22, 20);
    if (tid == RT_NULL)
    {
        rt_kprintf("edgitalk_auto: thread create failed\n");
        return;
    }

    rt_thread_startup(tid);
    rt_kprintf("edgitalk_auto: publish every %d ms\n", AUTO_PUBLISH_PERIOD_MS);
}

int main(void)
{
    rt_kprintf("Hello RT-Thread\r\n");
    rt_kprintf("It's cortex-m55\r\n");
    rt_pin_mode(LED_PIN_G, PIN_MODE_OUTPUT);
    cough_model_start();
    auto_publish_start();

    while (1)
    {
        rt_pin_write(LED_PIN_G, PIN_LOW);
        rt_thread_mdelay(500);
        rt_pin_write(LED_PIN_G, PIN_HIGH);
        rt_thread_mdelay(500);
    }
    return 0;
}
