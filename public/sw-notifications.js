/* Robotera BD — Service Worker Notification Click Handler (Desktop & Mobile Browser + PWA) */
self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  if (event.action === 'dismiss') {
    return;
  }

  var notifData = event.notification && event.notification.data ? event.notification.data : {};
  var targetUrl = typeof notifData.url === 'string' && notifData.url ? notifData.url : '/';
  var productId = typeof notifData.productId === 'string' ? notifData.productId : '';

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (var i = 0; i < clientList.length; i++) {
          var client = clientList[i];
          if (client && 'focus' in client) {
            client.focus().catch(function () {});
            try {
              client.postMessage({
                type: 'ROBOTERA_NAVIGATE_PRODUCT',
                productId: productId,
                url: targetUrl,
              });
            } catch (_err) {
              // Ignore cross-context message failures
            }
            return client;
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
