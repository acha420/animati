from django.contrib import admin

from .models import AnimationProject


@admin.register(AnimationProject)
class AnimationProjectAdmin(admin.ModelAdmin):
    list_display = ('title', 'owner', 'fps', 'width', 'height', 'updated_at')
    list_filter = ('fps', 'created_at', 'updated_at')
    search_fields = ('title', 'owner__username')

# Register your models here.
