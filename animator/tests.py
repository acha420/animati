import json

from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse

from .models import AnimationProject


class AnimationProjectFlowTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(username='artist', password='AnimatiPass123!')

    def test_authenticated_user_can_create_open_and_save_project(self):
        self.client.login(username='artist', password='AnimatiPass123!')

        response = self.client.post(reverse('create_project'), {
            'title': 'Walk cycle',
            'width': 1280,
            'height': 720,
            'fps': 12,
        })
        project = AnimationProject.objects.get(owner=self.user)
        self.assertRedirects(response, reverse('editor', args=[project.id]))

        editor = self.client.get(reverse('editor', args=[project.id]))
        self.assertContains(editor, 'Walk cycle')

        save = self.client.post(
            reverse('save_project', args=[project.id]),
            data=json.dumps({
                'title': 'Walk cycle v2',
                'width': 1280,
                'height': 720,
                'fps': 24,
                'project_data': {'frames': [], 'layers': []},
                'thumbnail': '',
            }),
            content_type='application/json',
        )
        self.assertEqual(save.status_code, 200)
        project.refresh_from_db()
        self.assertEqual(project.title, 'Walk cycle v2')
        self.assertEqual(project.fps, 24)
