from django.conf import settings
from django.db import models


class AnimationProject(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='animation_projects')
    title = models.CharField(max_length=120)
    width = models.PositiveIntegerField(default=1280)
    height = models.PositiveIntegerField(default=720)
    fps = models.PositiveIntegerField(default=12)
    project_data = models.JSONField(default=dict, blank=True)
    thumbnail = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-updated_at']

    def __str__(self):
        return self.title
