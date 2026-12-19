# No URI after upstream name: forward the incoming prefix unchanged.
proxy_pass http://i2p_queue;
proxy_http_version 1.1;
proxy_set_header Host $http_host;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header Upgrade $http_upgrade;
proxy_set_header Connection $i2p_queue_connection;
proxy_connect_timeout 5s;
proxy_read_timeout 75s;
proxy_send_timeout 75s;
proxy_buffering off;
client_max_body_size 8k;
